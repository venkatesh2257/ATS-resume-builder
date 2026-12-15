import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db, isDbConfigured } from "@/db";
import { applications, jobs } from "@/db/schema";
import { getActiveResume, updateApplicationStatus } from "@/lib/store";

export const maxDuration = 60;

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const action = body.action as "mark_applied" | "skip" | "approve_submit" | undefined;

  if (!action || !["mark_applied", "skip", "approve_submit"].includes(action)) {
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  if (action === "mark_applied") {
    await updateApplicationStatus(id, session.user.id, {
      status: "applied",
      statusReason: "Marked as applied after manual review",
      appliedAt: new Date(),
    });
    return NextResponse.json({ ok: true, status: "applied" });
  }

  if (action === "skip") {
    await updateApplicationStatus(id, session.user.id, {
      status: "skipped",
      statusReason: "Skipped by user",
    });
    return NextResponse.json({ ok: true, status: "skipped" });
  }

  // approve_submit: re-run Playwright worker in live mode (dryRun: false)
  const workerUrl = process.env.WORKER_URL;
  if (!workerUrl) {
    return NextResponse.json({ error: "Playwright worker URL not configured." }, { status: 400 });
  }

  const resume = await getActiveResume(session.user.id);
  if (!resume) {
    return NextResponse.json({ error: "No active resume found." }, { status: 400 });
  }

  let applyUrl = "";
  let platform = "generic";
  let company = "";
  let title = "";
  let coverLetter = "";

  if (isDbConfigured) {
    const rows = await db
      .select({ app: applications, job: jobs })
      .from(applications)
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .where(and(eq(applications.id, id), eq(applications.userId, session.user.id)))
      .limit(1);

    if (!rows[0]) {
      return NextResponse.json({ error: "Application not found" }, { status: 404 });
    }
    applyUrl = rows[0].job.applyUrl;
    platform = rows[0].job.platform;
    company = rows[0].job.company;
    title = rows[0].job.title;
    coverLetter = rows[0].app.coverLetter || "";
  }

  try {
    const origin = process.env.NEXTAUTH_URL || new URL(req.url).origin;
    const callbackUrl = `${origin.replace(/\/$/, "")}/api/applications/${id}/callback`;
    const payload = {
      applicationId: id,
      userId: session.user.id,
      platform,
      applyUrl,
      company,
      title,
      dryRun: false,
      profile: resume.profile,
      coverLetter,
      resumeFileName: resume.fileName,
      resumeBase64: resume.fileBase64,
      callbackUrl,
    };

    // Prefer non-blocking /apply-async so Vercel never hits serverless timeout
    const asyncRes = await fetch(`${workerUrl}/apply-async`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Worker-Secret": process.env.WORKER_SECRET || "",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    });

    if (asyncRes.ok) {
      await updateApplicationStatus(id, session.user.id, {
        status: "applying",
        statusReason: "Worker is opening the form, filling your details, and submitting...",
      });
      return NextResponse.json({
        ok: true,
        status: "applying",
        reason: "Worker started — status will update automatically in a few seconds.",
      });
    }

    // Fallback to synchronous /apply if worker hasn't deployed /apply-async yet
    if (asyncRes.status !== 404) {
      return NextResponse.json({ error: `Worker returned HTTP ${asyncRes.status}` }, { status: 502 });
    }

    const wRes = await fetch(`${workerUrl}/apply`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Worker-Secret": process.env.WORKER_SECRET || "",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });

    if (!wRes.ok) {
      return NextResponse.json({ error: `Worker returned HTTP ${wRes.status}` }, { status: 502 });
    }

    const wData = await wRes.json();
    await updateApplicationStatus(id, session.user.id, {
      status: wData.status || "needs_review",
      statusReason: wData.reason || "Processed by Playwright worker",
      workerLog: wData.log || null,
      appliedAt: wData.status === "applied" ? new Date() : null,
    });

    return NextResponse.json({ ok: true, status: wData.status, reason: wData.reason });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Worker request failed";
    return NextResponse.json({ error: msg }, { status: 502 });
  }
}
