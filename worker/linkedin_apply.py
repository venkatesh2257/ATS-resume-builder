import base64
import os
import re
import tempfile
import urllib.parse
from pathlib import Path
from typing import Any, Dict, List, Optional

from playwright.async_api import async_playwright

PROFILE_DIR = str(Path(__file__).resolve().parent / ".linkedin_profile")
SESSION_MARKER = Path(PROFILE_DIR) / ".connected"


def is_linkedin_connected() -> bool:
    return Path(PROFILE_DIR).exists() and SESSION_MARKER.exists()


async def connect_linkedin_browser() -> Dict[str, Any]:
    """
    Opens a visible (headed) Chromium window using a persistent profile so the user
    can log into their own LinkedIn account (including 2FA/checkpoints).
    Waits up to 180s for login completion, then saves the session marker.
    """
    os.makedirs(PROFILE_DIR, exist_ok=True)
    async with async_playwright() as p:
        context = await p.chromium.launch_persistent_context(
            user_data_dir=PROFILE_DIR,
            headless=False,
            viewport={"width": 1280, "height": 840},
        )
        page = context.pages[0] if context.pages else await context.new_page()
        await page.goto("https://www.linkedin.com/login", wait_until="domcontentloaded", timeout=30000)

        logged_in = False
        for _ in range(90):  # up to 180 seconds
            await page.wait_for_timeout(2000)
            url = page.url.lower()
            if any(seg in url for seg in ["/feed", "/jobs", "/mynetwork", "/in/"]):
                logged_in = True
                break
            # Stop early if user closed the browser
            if context.pages == []:
                break

        if logged_in:
            SESSION_MARKER.write_text("connected", encoding="utf-8")

        await context.close()
        return {
            "connected": logged_in or is_linkedin_connected(),
            "message": "LinkedIn session connected and saved locally."
            if logged_in
            else "Login window closed before reaching LinkedIn feed. Please try Connect LinkedIn again.",
        }


async def _fill_easy_apply_modal(modal, profile: Dict[str, Any], tmp_resume_path: Optional[str], logs: List[str]):
    """Fills common Easy Apply modal inputs (phone, email, experience numbers, resume)."""
    phone = str(profile.get("phone", "")).strip()
    email = str(profile.get("email", "")).strip()
    exp_years = "5"
    m_exp = re.search(r"(\d+)", str(profile.get("yearsExp", "5")))
    if m_exp:
        exp_years = m_exp.group(1)

    # Phone / Email inputs
    if phone:
        for sel in ['input[id*="phoneNumber"]', 'input[name*="phone" i]', 'input[type="tel"]']:
            try:
                loc = modal.locator(sel).first
                if await loc.count() > 0 and await loc.is_visible() and not (await loc.input_value()).strip():
                    await loc.fill(phone)
                    logs.append("Filled phone number")
                    break
            except Exception:
                continue

    if email:
        for sel in ['input[type="email"]', 'input[id*="email" i]']:
            try:
                loc = modal.locator(sel).first
                if await loc.count() > 0 and await loc.is_visible() and not (await loc.input_value()).strip():
                    await loc.fill(email)
                    logs.append("Filled email")
                    break
            except Exception:
                continue

    # Numeric experience inputs
    try:
        num_inputs = modal.locator('input[type="text"], input[type="number"]')
        cnt = await num_inputs.count()
        for i in range(min(cnt, 10)):
            inp = num_inputs.nth(i)
            if not await inp.is_visible():
                continue
            val = (await inp.input_value()).strip()
            if val:
                continue
            inp_id = (await inp.get_attribute("id") or "").lower()
            aria = (await inp.get_attribute("aria-label") or "").lower()
            if "year" in inp_id or "year" in aria or "experience" in aria or "numeric" in inp_id:
                await inp.fill(exp_years)
                logs.append(f"Filled experience ({exp_years} yrs)")
    except Exception:
        pass

    # Resume upload if file input is visible and no resume already selected
    if tmp_resume_path:
        try:
            file_inp = modal.locator('input[type="file"]').first
            if await file_inp.count() > 0:
                await file_inp.set_input_files(tmp_resume_path)
                logs.append("Uploaded resume PDF")
        except Exception:
            pass


async def run_linkedin_easy_apply(
    keywords: str,
    location: str = "",
    limit: int = 5,
    dry_run: bool = False,
    profile: Optional[Dict[str, Any]] = None,
    resume_file_name: str = "resume.pdf",
    resume_base64: str = "",
) -> Dict[str, Any]:
    """
    Searches LinkedIn Easy Apply jobs (f_AL=true) using the saved persistent session,
    fills Easy Apply modals, and submits (or stops before Submit when dry_run=True).
    """
    if not is_linkedin_connected():
        return {
            "ok": False,
            "error": "LinkedIn is not connected yet. Click 'Connect LinkedIn' first.",
            "results": [],
        }

    profile = profile or {}
    tmp_path: Optional[str] = None
    if resume_base64:
        suffix = os.path.splitext(resume_file_name)[1] or ".pdf"
        fd, tmp_path = tempfile.mkstemp(suffix=suffix)
        with os.fdopen(fd, "wb") as f:
            f.write(base64.b64decode(resume_base64))

    results: List[Dict[str, Any]] = []
    search_url = f"https://www.linkedin.com/jobs/search/?keywords={urllib.parse.quote(keywords)}&f_AL=true"
    if location:
        search_url += f"&location={urllib.parse.quote(location)}"

    try:
        async with async_playwright() as p:
            context = await p.chromium.launch_persistent_context(
                user_data_dir=PROFILE_DIR,
                headless=False,
                viewport={"width": 1280, "height": 840},
            )
            page = context.pages[0] if context.pages else await context.new_page()
            await page.goto(search_url, wait_until="domcontentloaded", timeout=30000)
            await page.wait_for_timeout(3000)

            # Verify session is still logged in & no CAPTCHA/checkpoint
            cur_url = page.url.lower()
            if "/login" in cur_url or "/checkpoint" in cur_url:
                await context.close()
                return {
                    "ok": False,
                    "error": "LinkedIn session expired or security checkpoint triggered. Please reconnect LinkedIn.",
                    "results": [],
                }

            cards = page.locator("li.jobs-search-results__list-item, div.job-card-container")
            card_count = await cards.count()
            processed = 0

            for idx in range(min(card_count, max(limit * 2, 10))):
                if processed >= limit:
                    break
                logs: List[str] = []
                card = cards.nth(idx)
                try:
                    await card.scroll_into_view_if_needed()
                    await card.click()
                    await page.wait_for_timeout(1800)

                    # Extract job title, company, and URL
                    title_el = page.locator("h1.t-24, h2.t-24, .job-details-jobs-unified-top-card__job-title").first
                    comp_el = page.locator(".job-details-jobs-unified-top-card__company-name, .jobs-unified-top-card__company-name").first
                    job_title = (await title_el.inner_text()).strip() if await title_el.count() > 0 else f"{keywords} Role"
                    company = (await comp_el.inner_text()).strip() if await comp_el.count() > 0 else "LinkedIn Employer"
                    job_url = page.url

                    easy_btn = page.locator("button.jobs-apply-button").first
                    if await easy_btn.count() == 0 or not await easy_btn.is_visible():
                        continue
                    btn_text = (await easy_btn.inner_text()).lower()
                    if "easy apply" not in btn_text:
                        continue

                    processed += 1
                    await easy_btn.click()
                    await page.wait_for_timeout(1500)
                    logs.append(f"Opened Easy Apply modal for {job_title} @ {company}")

                    modal = page.locator("div.jobs-easy-apply-modal").first
                    if await modal.count() == 0:
                        results.append({
                            "title": job_title,
                            "company": company,
                            "applyUrl": job_url,
                            "status": "needs_review",
                            "reason": "Easy Apply modal did not open.",
                            "log": "\n".join(logs),
                        })
                        continue

                    applied = False
                    for step in range(8):
                        await _fill_easy_apply_modal(modal, profile, tmp_path, logs)

                        submit_btn = modal.locator('button[aria-label="Submit application"], button:has-text("Submit application")').first
                        if await submit_btn.count() > 0 and await submit_btn.is_visible():
                            if dry_run:
                                logs.append("Dry-run: stopped before clicking Submit application")
                                results.append({
                                    "title": job_title,
                                    "company": company,
                                    "applyUrl": job_url,
                                    "status": "needs_review",
                                    "reason": "Dry-run filled Easy Apply modal. Disable Dry-Run to submit live.",
                                    "log": "\n".join(logs),
                                })
                                break

                            await submit_btn.click()
                            await page.wait_for_timeout(2500)
                            logs.append("Clicked Submit application")
                            body_low = (await page.inner_text("body")).lower()
                            if "application sent" in body_low or "your application was sent" in body_low:
                                applied = True
                            break

                        review_btn = modal.locator('button[aria-label="Review your application"], button:has-text("Review")').first
                        next_btn = modal.locator('button[aria-label="Continue to next step"], button:has-text("Next")').first
                        if await review_btn.count() > 0 and await review_btn.is_visible():
                            await review_btn.click()
                            await page.wait_for_timeout(1200)
                            logs.append("Clicked Review")
                        elif await next_btn.count() > 0 and await next_btn.is_visible():
                            await next_btn.click()
                            await page.wait_for_timeout(1200)
                            logs.append(f"Clicked Next (step {step + 1})")
                        else:
                            break

                    if not dry_run:
                        if applied:
                            results.append({
                                "title": job_title,
                                "company": company,
                                "applyUrl": job_url,
                                "status": "applied",
                                "reason": "Submitted via LinkedIn Easy Apply.",
                                "log": "\n".join(logs),
                            })
                        else:
                            results.append({
                                "title": job_title,
                                "company": company,
                                "applyUrl": job_url,
                                "status": "needs_review",
                                "reason": "Easy Apply requires additional screening answers. Finish via Open Form.",
                                "log": "\n".join(logs),
                            })

                    # Close modal if still open
                    try:
                        dismiss_btn = page.locator('button[aria-label="Dismiss"]').first
                        if await dismiss_btn.count() > 0 and await dismiss_btn.is_visible():
                            await dismiss_btn.click()
                            await page.wait_for_timeout(600)
                            discard_btn = page.locator('button[data-control-name="discard_application_confirm_btn"], button:has-text("Discard")').first
                            if await discard_btn.count() > 0 and await discard_btn.is_visible():
                                await discard_btn.click()
                                await page.wait_for_timeout(500)
                    except Exception:
                        pass
                except Exception as exc:
                    results.append({
                        "title": "LinkedIn Easy Apply Job",
                        "company": "LinkedIn",
                        "applyUrl": search_url,
                        "status": "needs_review",
                        "reason": f"Easy Apply step error: {exc}",
                        "log": "\n".join(logs),
                    })

            await context.close()
            return {"ok": True, "results": results}
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)
