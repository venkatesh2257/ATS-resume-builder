import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, isDbConfigured } from "@/db";
import { autoApplySettings } from "@/db/schema";
import { discoverRealJobs } from "@/lib/jobs/fetchers";
import { generateTailoredCoverNote, scoreJobAgainstProfile } from "@/lib/resume-parser";
import { createOrUpdateApplication, getActiveResume, upsertJobs } from "@/lib/store";

export const maxDuration = 60;

export async function GET(req: Request) {
  const authHeader = req.headers.get("authorization");
  if (process.env.CRON_SECRET && authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isDbConfigured) {
    return NextResponse.json({ skipped: true, reason: "Database not configured" });
  }

  const activeUsers = await db
    .select()
    .from(autoApplySettings)
    .where(eq(autoApplySettings.enabled, true));

  let queuedCount = 0;

  for (const userSetting of activeUsers) {
    const resume = await getActiveResume(userSetting.userId);
    if (!resume) continue;

    const realJobs = await discoverRealJobs(resume.profile.targetRoles, userSetting.customBoards);
    const idMap = await upsertJobs(realJobs);

    const candidates = realJobs
      .map((j) => ({
        job: j,
        scoreData: scoreJobAgainstProfile(j.title, j.description, j.tags, resume.profile),
      }))
      .filter((x) => x.scoreData.score >= userSetting.minMatchScore)
      .sort((a, b) => b.scoreData.score - a.scoreData.score)
      .slice(0, Math.min(5, userSetting.dailyLimit));

    for (const c of candidates) {
      const coverLetter = await generateTailoredCoverNote(
        c.job.title,
        c.job.company,
        c.job.description,
        resume.profile
      );
      await createOrUpdateApplication({
        userId: userSetting.userId,
        jobId: idMap.get(c.job.externalId)!,
        resumeId: resume.id,
        matchScore: c.scoreData.score,
        matchedSkills: c.scoreData.matchedSkills,
        missingSkills: c.scoreData.missingSkills,
        coverLetter,
        status: "queued",
        statusReason: "Queued by autonomous daily cron",
        workerLog: null,
        appliedAt: null,
      });
      queuedCount++;
    }
  }

  return NextResponse.json({ ok: true, usersProcessed: activeUsers.length, queuedCount });
}
