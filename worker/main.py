import asyncio
import base64
import json
import os
import tempfile
import urllib.request
from typing import Any, Dict, Optional

from fastapi import BackgroundTasks, FastAPI, Header, HTTPException
from playwright.async_api import async_playwright
from pydantic import BaseModel

from linkedin_apply import (
    connect_linkedin_browser,
    is_linkedin_connected,
    run_linkedin_easy_apply,
)

app = FastAPI(title="AutoApply Open Playwright Worker")

WORKER_SECRET = os.getenv("WORKER_SECRET", "")


class ApplyRequest(BaseModel):
    applicationId: str
    userId: str = ""
    platform: str
    applyUrl: str
    company: str
    title: str
    dryRun: bool = False
    profile: Dict[str, Any]
    coverLetter: str = ""
    resumeFileName: str = "resume.pdf"
    resumeBase64: str = ""
    callbackUrl: str = ""


@app.get("/health")
async def health():
    return {"ok": True, "service": "playwright-worker"}


async def _fill_if_present(page, selectors: list[str], value: str) -> bool:
    if not value:
        return False
    for sel in selectors:
        try:
            loc = page.locator(sel).first
            if await loc.count() > 0 and await loc.is_visible():
                await loc.fill(value)
                return True
        except Exception:
            continue
    return False


async def _run_playwright_apply(req: ApplyRequest) -> Dict[str, Any]:

    logs: list[str] = []
    full_name = str(req.profile.get("fullName", "")).strip()
    parts = full_name.split(" ", 1)
    first_name = parts[0] if parts else ""
    last_name = parts[1] if len(parts) > 1 else ""

    email = str(req.profile.get("email", ""))
    phone = str(req.profile.get("phone", ""))
    linkedin = str(req.profile.get("linkedinUrl", ""))
    github = str(req.profile.get("githubUrl", ""))

    tmp_path: Optional[str] = None
    if req.resumeBase64:
        suffix = os.path.splitext(req.resumeFileName)[1] or ".pdf"
        fd, tmp_path = tempfile.mkstemp(suffix=suffix)
        with os.fdopen(fd, "wb") as f:
            f.write(base64.b64decode(req.resumeBase64))

    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            context = await browser.new_context()
            page = await context.new_page()
            await page.goto(req.applyUrl, wait_until="domcontentloaded", timeout=25000)
            await page.wait_for_timeout(1500)
            logs.append(f"Opened {req.applyUrl}")

            # Respect anti-bot / CAPTCHA gates — never bypass
            content_lower = (await page.content()).lower()
            if any(k in content_lower for k in ["g-recaptcha", "hcaptcha", "cf-turnstile", "verify you are human"]):
                await browser.close()
                return {
                    "status": "needs_review",
                    "reason": "CAPTCHA / human verification detected on employer form. Please submit manually via Open Form.",
                    "log": "\n".join(logs),
                }

            # If we landed on a job description page without an email/file input, try clicking an Apply button first
            if await page.locator('input[type="email"], input[type="file"]').count() == 0:
                for apply_sel in [
                    'a:has-text("Apply for this job")',
                    'a:has-text("Apply Now")',
                    'a:has-text("Apply for position")',
                    'a:has-text("Jetzt bewerben")',
                    'a:has-text("Bewerben")',
                    'button:has-text("Apply for this job")',
                    'button:has-text("Apply Now")',
                    'button:has-text("Jetzt bewerben")',
                    'button:has-text("Bewerben")',
                    'a:has-text("Apply")',
                    'button:has-text("Apply")',
                ]:
                    try:
                        btn = page.locator(apply_sel).first
                        if await btn.count() > 0 and await btn.is_visible():
                            href = await btn.get_attribute("href")
                            if href and href.startswith("mailto:"):
                                await browser.close()
                                return {
                                    "status": "needs_review",
                                    "reason": f"Employer accepts email applications only ({href}). Please apply via Open Form.",
                                    "log": "\n".join(logs),
                                }
                            target_attr = await btn.get_attribute("target")
                            if target_attr == "_blank" and href and href.startswith("http"):
                                await page.goto(href, wait_until="domcontentloaded", timeout=25000)
                                await page.wait_for_timeout(1500)
                                logs.append(f"Followed external apply link: {href}")
                            else:
                                await btn.click()
                                await page.wait_for_timeout(2000)
                                logs.append(f"Clicked apply link/button: {apply_sel}")
                            break
                    except Exception:
                        continue

            # Check main page or Greenhouse/embedded iframe
            target_frame = page
            for frame in page.frames:
                if "greenhouse" in frame.url or "lever" in frame.url or "ashby" in frame.url:
                    target_frame = frame
                    logs.append(f"Switched to ATS frame: {frame.url}")
                    break

            filled = 0
            filled_names: list[str] = []
            if await _fill_if_present(target_frame, ['input[name="first_name"]', 'input[id*="first_name"]', 'input[autocomplete="given-name"]', 'input[placeholder*="First" i]', 'input[name*="vorname" i]'], first_name):
                filled += 1
                filled_names.append("first_name")
            if await _fill_if_present(target_frame, ['input[name="last_name"]', 'input[id*="last_name"]', 'input[autocomplete="family-name"]', 'input[placeholder*="Last" i]', 'input[name*="nachname" i]'], last_name):
                filled += 1
                filled_names.append("last_name")
            if await _fill_if_present(target_frame, ['input[name="name"]', 'input[placeholder*="Full name" i]', 'input[placeholder*="Your name" i]', 'input[name*="full_name" i]', 'input[name*="nome" i]'], full_name):
                filled += 1
                filled_names.append("full_name")
            if await _fill_if_present(target_frame, ['input[type="email"]', 'input[name*="email" i]', 'input[placeholder*="Email" i]', 'input[placeholder*="E-Mail" i]'], email):
                filled += 1
                filled_names.append("email")
            if await _fill_if_present(target_frame, ['input[type="tel"]', 'input[name*="phone" i]', 'input[placeholder*="Phone" i]', 'input[name*="telefon" i]', 'input[name*="telefone" i]'], phone):
                filled += 1
                filled_names.append("phone")
            if await _fill_if_present(target_frame, ['input[name*="linkedin" i]', 'input[placeholder*="LinkedIn" i]'], linkedin):
                filled += 1
                filled_names.append("linkedin")
            if await _fill_if_present(target_frame, ['input[name*="github" i]', 'input[placeholder*="GitHub" i]'], github):
                filled += 1
                filled_names.append("github")
            if await _fill_if_present(target_frame, ['textarea[name*="cover" i]', 'textarea[name*="letter" i]', 'textarea[name*="comments" i]', 'textarea[placeholder*="cover" i]'], req.coverLetter):
                filled += 1
                filled_names.append("cover_letter")

            # Fallback: label-based matching for any remaining visible text/email/tel inputs
            if filled < 2:
                label_map = [
                    (["first name", "given name", "vorname"], first_name),
                    (["last name", "surname", "family name", "nachname"], last_name),
                    (["full name", "your name", "name"], full_name),
                    (["email", "e-mail"], email),
                    (["phone", "mobile", "telephone", "telefon"], phone),
                ]
                for keywords, val in label_map:
                    if not val:
                        continue
                    for kw in keywords:
                        try:
                            inp = target_frame.get_by_label(kw, exact=False).first
                            if await inp.count() > 0 and await inp.is_visible():
                                current_val = await inp.input_value()
                                if not current_val:
                                    await inp.fill(val)
                                    filled += 1
                                    break
                        except Exception:
                            continue

            logs.append(f"Filled {filled} text fields ({', '.join(filled_names) or 'none'})")

            if tmp_path:
                try:
                    file_input = target_frame.locator('input[type="file"]').first
                    if await file_input.count() > 0:
                        await file_input.set_input_files(tmp_path)
                        filled += 1
                        filled_names.append("resume")
                        logs.append("Uploaded resume file")
                except Exception as e:
                    logs.append(f"Resume file upload skipped: {e}")

            # Auto-check required consent/GDPR checkboxes on application forms
            if filled >= 1:
                try:
                    req_boxes = target_frame.locator('input[type="checkbox"][required]')
                    cnt = await req_boxes.count()
                    for i in range(min(cnt, 5)):
                        box = req_boxes.nth(i)
                        if await box.is_visible() and not await box.is_checked():
                            await box.check()
                            logs.append("Checked required consent checkbox")
                except Exception:
                    pass

            if req.dryRun:
                await browser.close()
                return {
                    "status": "needs_review",
                    "reason": f"Dry-run completed ({filled} fields filled). Disable Dry-Run in Settings for live submission.",
                    "log": "\n".join(logs),
                }

            # Attempt submit if standard ATS form and fields were filled
            if filled >= 1:
                for sub_sel in [
                    'button[type="submit"]',
                    'input[type="submit"]',
                    'button:has-text("Submit Application")',
                    'button:has-text("Submit application")',
                    'button:has-text("Bewerbung absenden")',
                    'button:has-text("Absenden")',
                    'button:has-text("Submit")',
                    'button:has-text("Send Application")',
                ]:
                    try:
                        submit_btn = target_frame.locator(sub_sel).first
                        if await submit_btn.count() > 0 and await submit_btn.is_visible():
                            pre_url = page.url.lower()
                            await submit_btn.click()
                            await page.wait_for_timeout(4000)
                            logs.append(f"Clicked submit button: {sub_sel}")

                            try:
                                post_text = (await target_frame.inner_text("body")).lower()
                            except Exception:
                                try:
                                    post_text = (await page.inner_text("body")).lower()
                                except Exception:
                                    post_text = ""

                            post_url = page.url.lower()
                            confirmed = any(
                                phrase in post_text or phrase in post_url
                                for phrase in [
                                    "thank you for applying",
                                    "application has been submitted",
                                    "application submitted",
                                    "we have received your application",
                                    "application received",
                                    "thanks for applying",
                                    "successfully submitted",
                                    "confirmation",
                                    "thank-you",
                                    "thank_you",
                                ]
                            ) or (post_url != pre_url and "thanks" in post_url)
                            has_validation_err = any(
                                err in post_text
                                for err in [
                                    "this field is required",
                                    "is required",
                                    "please complete",
                                    "required field",
                                    "verify you are human",
                                ]
                            )

                            await browser.close()
                            if confirmed and not has_validation_err:
                                return {
                                    "status": "applied",
                                    "reason": f"Confirmed submitted on {req.platform} ({filled} fields filled).",
                                    "log": "\n".join(logs),
                                }
                            return {
                                "status": "needs_review",
                                "reason": f"Filled {filled} fields and clicked submit, but employer form requires additional required questions or verification. Please finish via Open Form.",
                                "log": "\n".join(logs),
                            }
                    except Exception:
                        continue

            await browser.close()
            return {
                "status": "needs_review",
                "reason": f"Filled {filled} fields; custom screening questions require quick manual review.",
                "log": "\n".join(logs),
            }
    except Exception as exc:
        return {
            "status": "needs_review",
            "reason": f"Playwright navigation error: {exc}",
            "log": "\n".join(logs),
        }
    finally:
        if tmp_path and os.path.exists(tmp_path):
            os.remove(tmp_path)


def _post_callback(callback_url: str, payload: Dict[str, Any]):
    if not callback_url:
        return
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        callback_url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "X-Worker-Secret": WORKER_SECRET,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        resp.read()


async def _apply_async_and_callback(req: ApplyRequest):
    result = await _run_playwright_apply(req)
    result["userId"] = req.userId
    try:
        await asyncio.to_thread(_post_callback, req.callbackUrl, result)
    except Exception:
        pass


@app.post("/apply")
async def apply_to_job(
    req: ApplyRequest,
    x_worker_secret: Optional[str] = Header(default=None),
):
    if WORKER_SECRET and x_worker_secret != WORKER_SECRET:
        raise HTTPException(status_code=401, detail="Invalid worker secret")
    return await _run_playwright_apply(req)


@app.post("/apply-async")
async def apply_to_job_async(
    req: ApplyRequest,
    background_tasks: BackgroundTasks,
    x_worker_secret: Optional[str] = Header(default=None),
):
    if WORKER_SECRET and x_worker_secret != WORKER_SECRET:
        raise HTTPException(status_code=401, detail="Invalid worker secret")
    background_tasks.add_task(_apply_async_and_callback, req)
    return {"ok": True, "status": "applying"}


class LinkedInApplyRequest(BaseModel):
    keywords: str = "Software Engineer"
    location: str = ""
    limit: int = 5
    dryRun: bool = False
    profile: Dict[str, Any] = {}
    resumeFileName: str = "resume.pdf"
    resumeBase64: str = ""


@app.get("/linkedin/status")
async def linkedin_status(x_worker_secret: Optional[str] = Header(default=None)):
    if WORKER_SECRET and x_worker_secret != WORKER_SECRET:
        raise HTTPException(status_code=401, detail="Invalid worker secret")
    return {"connected": is_linkedin_connected()}


@app.post("/linkedin/connect")
async def linkedin_connect(x_worker_secret: Optional[str] = Header(default=None)):
    if WORKER_SECRET and x_worker_secret != WORKER_SECRET:
        raise HTTPException(status_code=401, detail="Invalid worker secret")
    return await connect_linkedin_browser()


@app.post("/linkedin/easy-apply")
async def linkedin_easy_apply(
    req: LinkedInApplyRequest,
    x_worker_secret: Optional[str] = Header(default=None),
):
    if WORKER_SECRET and x_worker_secret != WORKER_SECRET:
        raise HTTPException(status_code=401, detail="Invalid worker secret")
    return await run_linkedin_easy_apply(
        keywords=req.keywords,
        location=req.location,
        limit=req.limit,
        dry_run=req.dryRun,
        profile=req.profile,
        resume_file_name=req.resumeFileName,
        resume_base64=req.resumeBase64,
    )
