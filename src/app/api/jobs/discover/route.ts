import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { discoverRealJobs } from "@/lib/jobs/fetchers";
import { scoreJobAgainstProfile } from "@/lib/resume-parser";
import { getActiveResume, getUserSettings, upsertJobs } from "@/lib/store";

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const resume = await getActiveResume(session.user.id);
  if (!resume) {
    return NextResponse.json(
      { error: "Please upload your resume first so we can match real jobs to your roles and skills." },
      { status: 400 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const queryRole = typeof body.role === "string" && body.role.trim() ? body.role.trim() : null;
  const settings = await getUserSettings(session.user.id);

  const roles = queryRole ? [queryRole, ...resume.profile.targetRoles] : resume.profile.targetRoles;
  const rawJobs = await discoverRealJobs(roles, settings.customBoards);

  const filtered = rawJobs.filter((j) => {
    if (settings.remoteOnly && !j.remote) return false;
    if (settings.excludedCompanies.some((c) => j.company.toLowerCase().includes(c.toLowerCase()))) return false;
    return true;
  });

  const idMap = await upsertJobs(filtered);

  const scored = filtered
    .map((j) => {
      const { score, matchedSkills, missingSkills } = scoreJobAgainstProfile(
        j.title,
        j.description,
        j.tags,
        resume.profile
      );
      return {
        id: idMap.get(j.externalId)!,
        externalId: j.externalId,
        platform: j.platform,
        company: j.company,
        title: j.title,
        location: j.location,
        remote: j.remote,
        url: j.url,
        applyUrl: j.applyUrl,
        salary: j.salary ?? null,
        tags: j.tags,
        descriptionSnippet: j.description.slice(0, 260),
        matchScore: score,
        matchedSkills,
        missingSkills,
      };
    })
    .sort((a, b) => {
      const aDirect = ["greenhouse", "lever", "ashby"].includes(a.platform) ? 8 : 0;
      const bDirect = ["greenhouse", "lever", "ashby"].includes(b.platform) ? 8 : 0;
      return b.matchScore + bDirect - (a.matchScore + aDirect);
    })
    .slice(0, 50);

  return NextResponse.json({
    totalDiscovered: rawJobs.length,
    jobs: scored,
  });
}
