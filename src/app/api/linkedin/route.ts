import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { generateTailoredCoverNote } from "@/lib/resume-parser";
import {
  createOrUpdateApplication,
  getActiveResume,
  getUserSettings,
} from "@/lib/store";

export const maxDuration = 60;

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const workerUrl = process.env.WORKER_URL;
  if (!workerUrl) {
    return NextResponse.json({ connected: false, workerConfigured: false });
  }
  try {
    const res = await fetch(`${workerUrl}/linkedin/status`, {
      headers: { "X-Worker-Secret": process.env.WORKER_SECRET || "" },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) {
      return NextResponse.json({ connected: false, workerConfigured: true, workerOnline: false });
    }
    const data = await res.json();
    return NextResponse.json({
      connected: Boolean(data.connected),
      workerConfigured: true,
      workerOnline: true,
    });
  } catch {
    return NextResponse.json({ connected: false, workerConfigured: true, workerOnline: false });
  }
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const workerUrl = process.env.WORKER_URL;
  if (!workerUrl) {
    return NextResponse.json(
      { error: "Local worker URL (WORKER_URL) is not configured in .env.local." },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const action = body.action as "connect" | "apply" | undefined;

  if (action === "connect") {
    try {
      const res = await fetch(`${workerUrl}/linkedin/connect`, {
        method: "POST",
        headers: { "X-Worker-Secret": process.env.WORKER_SECRET || "" },
        signal: AbortSignal.timeout(190000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return NextResponse.json({ error: data.detail || `Worker HTTP ${res.status}` }, { status: 502 });
      }
      return NextResponse.json(data);
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Failed to launch LinkedIn login browser" },
        { status: 502 }
      );
    }
  }

  if (action === "apply") {
    const resume = await getActiveResume(session.user.id);
    if (!resume) {
      return NextResponse.json({ error: "Upload a resume first." }, { status: 400 });
    }
    const settings = await getUserSettings(session.user.id);
    const keywords =
      (typeof body.keywords === "string" && body.keywords.trim()) ||
      resume.profile.targetRoles[0] ||
      "Software Engineer";
    const location = typeof body.location === "string" ? body.location.trim() : "";
    const limit = Math.min(Number(body.limit) || settings.dailyLimit || 5, 25);

    try {
      const res = await fetch(`${workerUrl}/linkedin/easy-apply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Worker-Secret": process.env.WORKER_SECRET || "",
        },
        body: JSON.stringify({
          keywords,
          location,
          limit,
          dryRun: settings.dryRun,
          profile: resume.profile,
          resumeFileName: resume.fileName,
          resumeBase64: resume.fileBase64,
        }),
        signal: AbortSignal.timeout(300000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        return NextResponse.json(
          { error: data.error || data.detail || `LinkedIn Easy Apply failed (HTTP ${res.status})` },
          { status: 400 }
        );
      }

      const items = Array.isArray(data.results) ? data.results : [];
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const coverLetter = await generateTailoredCoverNote(
          item.title,
          item.company,
          item.title,
          resume.profile
        );
        const extId = `linkedin:${Buffer.from(item.applyUrl || `${item.company}-${item.title}-${i}`).toString("base64").slice(0, 24)}`;
        await createOrUpdateApplication({
          userId: session.user.id,
          jobId: extId,
          resumeId: resume.id,
          matchScore: 85,
          matchedSkills: resume.profile.skills.slice(0, 4),
          missingSkills: [],
          coverLetter,
          status: item.status || "needs_review",
          statusReason: item.reason || "Processed via LinkedIn Easy Apply",
          workerLog: item.log || null,
          appliedAt: item.status === "applied" ? new Date() : null,
          job: {
            id: extId,
            externalId: extId,
            platform: "linkedin",
            company: item.company || "LinkedIn Employer",
            title: item.title || keywords,
            location: location || "LinkedIn Easy Apply",
            remote: location.toLowerCase().includes("remote"),
            url: item.applyUrl || "https://www.linkedin.com/jobs/",
            applyUrl: item.applyUrl || "https://www.linkedin.com/jobs/",
            salary: null,
          },
        });
      }

      const appliedCount = items.filter((x: { status?: string }) => x.status === "applied").length;
      return NextResponse.json({
        ok: true,
        total: items.length,
        appliedCount,
        reviewCount: items.length - appliedCount,
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "LinkedIn Easy Apply request failed" },
        { status: 502 }
      );
    }
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}
