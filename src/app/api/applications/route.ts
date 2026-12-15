import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { generateTailoredCoverNote } from "@/lib/resume-parser";
import {
  createOrUpdateApplication,
  getActiveResume,
  getUserSettings,
  listUserApplications,
  updateApplicationStatus,
  upsertUserSettings,
} from "@/lib/store";

export const maxDuration = 60;

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const [apps, settings] = await Promise.all([
    listUserApplications(session.user.id),
    getUserSettings(session.user.id),
  ]);
  return NextResponse.json({ applications: apps, settings });
}

export async function PATCH(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const body = await req.json();
  const updated = await upsertUserSettings(session.user.id, {
    ...(typeof body.enabled === "boolean" ? { enabled: body.enabled } : {}),
    ...(typeof body.minMatchScore === "number" ? { minMatchScore: body.minMatchScore } : {}),
    ...(typeof body.dailyLimit === "number" ? { dailyLimit: body.dailyLimit } : {}),
    ...(typeof body.remoteOnly === "boolean" ? { remoteOnly: body.remoteOnly } : {}),
    ...(typeof body.dryRun === "boolean" ? { dryRun: body.dryRun } : {}),
    ...(Array.isArray(body.customBoards) ? { customBoards: body.customBoards } : {}),
  });
  return NextResponse.json({ settings: updated });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const resume = await getActiveResume(session.user.id);
  if (!resume) {
    return NextResponse.json({ error: "Upload a resume first." }, { status: 400 });
  }

  const body = await req.json();
  const jobsToApply = Array.isArray(body.jobs) ? body.jobs : [];
  if (jobsToApply.length === 0) {
    return NextResponse.json({ error: "No jobs selected for auto-apply." }, { status: 400 });
  }

  const settings = await getUserSettings(session.user.id);
  const existingApps = await listUserApplications(session.user.id);
  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const appliedToday = existingApps.filter((a) => a.createdAt >= todayStart).length;
  const remainingQuota = Math.max(0, settings.dailyLimit - appliedToday);

  if (remainingQuota === 0) {
    return NextResponse.json(
      { error: `Daily autonomous apply limit (${settings.dailyLimit}) reached for today.` },
      { status: 429 }
    );
  }

  const batch = jobsToApply.slice(0, remainingQuota);
  const workerUrl = process.env.WORKER_URL;
  const results = [];

  for (const job of batch) {
    const coverLetter = await generateTailoredCoverNote(
      job.title,
      job.company,
      job.descriptionSnippet || job.title,
      resume.profile
    );

    const app = await createOrUpdateApplication({
      userId: session.user.id,
      jobId: job.id,
      resumeId: resume.id,
      matchScore: job.matchScore ?? 75,
      matchedSkills: job.matchedSkills ?? [],
      missingSkills: job.missingSkills ?? [],
      coverLetter,
      status: workerUrl ? "applying" : "needs_review",
      statusReason: workerUrl ? "Dispatched to autonomous Playwright worker" : "Worker URL not configured — ready for 1-click manual or worker apply",
      workerLog: null,
      appliedAt: null,
      job: {
        id: job.id,
        externalId: job.externalId,
        platform: job.platform,
        company: job.company,
        title: job.title,
        location: job.location,
        remote: Boolean(job.remote),
        url: job.url,
        applyUrl: job.applyUrl,
        salary: job.salary ?? null,
      },
    });

    if (workerUrl) {
      try {
        const wRes = await fetch(`${workerUrl}/apply`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Worker-Secret": process.env.WORKER_SECRET || "",
          },
          body: JSON.stringify({
            applicationId: app.id,
            platform: job.platform,
            applyUrl: job.applyUrl,
            company: job.company,
            title: job.title,
            dryRun: settings.dryRun,
            profile: resume.profile,
            coverLetter,
            resumeFileName: resume.fileName,
            resumeBase64: resume.fileBase64,
          }),
          signal: AbortSignal.timeout(45000),
        });

        if (wRes.ok) {
          const wData = await wRes.json();
          await updateApplicationStatus(app.id, session.user.id, {
            status: wData.status || "needs_review",
            statusReason: wData.reason || "Processed by Playwright worker",
            workerLog: wData.log || null,
            appliedAt: wData.status === "applied" ? new Date() : null,
          });
          app.status = wData.status || "needs_review";
          app.statusReason = wData.reason || null;
        } else {
          await updateApplicationStatus(app.id, session.user.id, {
            status: "needs_review",
            statusReason: `Worker returned HTTP ${wRes.status}`,
          });
          app.status = "needs_review";
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Worker unreachable";
        await updateApplicationStatus(app.id, session.user.id, {
          status: "needs_review",
          statusReason: `Worker unreachable (${msg}) — open link to apply directly`,
        });
        app.status = "needs_review";
      }
    }

    results.push(app);
  }

  return NextResponse.json({ applications: results });
}
