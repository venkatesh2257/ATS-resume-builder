import { desc, eq } from "drizzle-orm";
import { db, isDbConfigured } from "@/db";
import {
  applications,
  autoApplySettings,
  jobs,
  resumes,
  type ParsedResumeProfile,
} from "@/db/schema";

export interface ResumeRecord {
  id: string;
  userId: string;
  fileName: string;
  fileType: string;
  fileBase64: string;
  rawText: string;
  profile: ParsedResumeProfile;
  isActive: boolean;
  createdAt: Date;
}

export interface SettingsRecord {
  userId: string;
  enabled: boolean;
  minMatchScore: number;
  dailyLimit: number;
  remoteOnly: boolean;
  preferredLocations: string[];
  excludedCompanies: string[];
  customBoards: Array<{ platform: "greenhouse" | "lever" | "ashby"; slug: string }>;
  dryRun: boolean;
}

export interface ApplicationRecord {
  id: string;
  userId: string;
  jobId: string;
  resumeId: string | null;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  coverLetter: string | null;
  status: string;
  statusReason: string | null;
  workerLog: string | null;
  appliedAt: Date | null;
  createdAt: Date;
  job?: {
    id: string;
    externalId: string;
    platform: string;
    company: string;
    title: string;
    location: string;
    remote: boolean;
    url: string;
    applyUrl: string;
    salary: string | null;
  };
}

// In-memory fallback when DATABASE_URL is not configured (local zero-config demo)
const mem = globalThis as unknown as {
  resumes?: Map<string, ResumeRecord[]>;
  settings?: Map<string, SettingsRecord>;
  jobs?: Map<string, { id: string; externalId: string; platform: string; company: string; title: string; location: string; remote: boolean; url: string; applyUrl: string; description: string; salary: string | null; tags: string[] }>;
  applications?: Map<string, ApplicationRecord[]>;
};
if (!mem.resumes) mem.resumes = new Map();
if (!mem.settings) mem.settings = new Map();
if (!mem.jobs) mem.jobs = new Map();
if (!mem.applications) mem.applications = new Map();

export async function getActiveResume(userId: string): Promise<ResumeRecord | null> {
  if (isDbConfigured) {
    const rows = await db
      .select()
      .from(resumes)
      .where(eq(resumes.userId, userId))
      .orderBy(desc(resumes.createdAt))
      .limit(1);
    return rows[0] ?? null;
  }
  const list = mem.resumes!.get(userId) ?? [];
  return list[0] ?? null;
}

export async function saveResume(data: Omit<ResumeRecord, "id" | "createdAt">): Promise<ResumeRecord> {
  if (isDbConfigured) {
    await db.update(resumes).set({ isActive: false }).where(eq(resumes.userId, data.userId));
    const [inserted] = await db.insert(resumes).values(data).returning();
    return inserted;
  }
  const rec: ResumeRecord = { ...data, id: crypto.randomUUID(), createdAt: new Date() };
  mem.resumes!.set(data.userId, [rec]);
  return rec;
}

export async function getUserSettings(userId: string): Promise<SettingsRecord> {
  const defaults: SettingsRecord = {
    userId,
    enabled: false,
    minMatchScore: 60,
    dailyLimit: 15,
    remoteOnly: false,
    preferredLocations: [],
    excludedCompanies: [],
    customBoards: [],
    dryRun: false,
  };
  if (isDbConfigured) {
    const rows = await db
      .select()
      .from(autoApplySettings)
      .where(eq(autoApplySettings.userId, userId))
      .limit(1);
    return rows[0] ?? defaults;
  }
  return mem.settings!.get(userId) ?? defaults;
}

export async function upsertUserSettings(
  userId: string,
  patch: Partial<Omit<SettingsRecord, "userId">>
): Promise<SettingsRecord> {
  const current = await getUserSettings(userId);
  const next: SettingsRecord = { ...current, ...patch, userId };
  if (isDbConfigured) {
    await db
      .insert(autoApplySettings)
      .values(next)
      .onConflictDoUpdate({
        target: autoApplySettings.userId,
        set: { ...patch, updatedAt: new Date() },
      });
    return next;
  }
  mem.settings!.set(userId, next);
  return next;
}

export async function upsertJobs(
  items: Array<{
    externalId: string;
    platform: string;
    company: string;
    title: string;
    location: string;
    remote: boolean;
    url: string;
    applyUrl: string;
    description: string;
    salary?: string;
    tags: string[];
    postedAt?: Date;
  }>
): Promise<Map<string, string>> {
  const idByExternal = new Map<string, string>();
  if (isDbConfigured) {
    for (const item of items) {
      const [row] = await db
        .insert(jobs)
        .values({
          externalId: item.externalId,
          platform: item.platform,
          company: item.company,
          title: item.title,
          location: item.location,
          remote: item.remote,
          url: item.url,
          applyUrl: item.applyUrl,
          description: item.description,
          salary: item.salary ?? null,
          tags: item.tags,
          postedAt: item.postedAt ?? null,
        })
        .onConflictDoUpdate({
          target: jobs.externalId,
          set: {
            title: item.title,
            location: item.location,
            description: item.description,
            fetchedAt: new Date(),
          },
        })
        .returning({ id: jobs.id, externalId: jobs.externalId });
      idByExternal.set(row.externalId, row.id);
    }
    return idByExternal;
  }

  for (const item of items) {
    const existing = mem.jobs!.get(item.externalId);
    const id = existing?.id ?? crypto.randomUUID();
    mem.jobs!.set(item.externalId, {
      id,
      externalId: item.externalId,
      platform: item.platform,
      company: item.company,
      title: item.title,
      location: item.location,
      remote: item.remote,
      url: item.url,
      applyUrl: item.applyUrl,
      description: item.description,
      salary: item.salary ?? null,
      tags: item.tags,
    });
    idByExternal.set(item.externalId, id);
  }
  return idByExternal;
}

export async function listUserApplications(userId: string): Promise<ApplicationRecord[]> {
  if (isDbConfigured) {
    const rows = await db
      .select({
        app: applications,
        job: {
          id: jobs.id,
          externalId: jobs.externalId,
          platform: jobs.platform,
          company: jobs.company,
          title: jobs.title,
          location: jobs.location,
          remote: jobs.remote,
          url: jobs.url,
          applyUrl: jobs.applyUrl,
          salary: jobs.salary,
        },
      })
      .from(applications)
      .innerJoin(jobs, eq(applications.jobId, jobs.id))
      .where(eq(applications.userId, userId))
      .orderBy(desc(applications.createdAt))
      .limit(100);

    return rows.map((r) => ({ ...r.app, job: r.job }));
  }

  return (mem.applications!.get(userId) ?? []).slice().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

export async function createOrUpdateApplication(
  rec: Omit<ApplicationRecord, "id" | "createdAt">
): Promise<ApplicationRecord> {
  if (isDbConfigured) {
    const [inserted] = await db.insert(applications).values(rec).returning();
    return inserted;
  }
  const full: ApplicationRecord = { ...rec, id: crypto.randomUUID(), createdAt: new Date() };
  const list = mem.applications!.get(rec.userId) ?? [];
  const filtered = list.filter((x) => x.jobId !== rec.jobId);
  filtered.unshift(full);
  mem.applications!.set(rec.userId, filtered);
  return full;
}

export async function updateApplicationStatus(
  id: string,
  userId: string,
  patch: Partial<Pick<ApplicationRecord, "status" | "statusReason" | "workerLog" | "appliedAt">>
) {
  if (isDbConfigured) {
    await db
      .update(applications)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(applications.id, id));
    return;
  }
  const list = mem.applications!.get(userId) ?? [];
  const item = list.find((x) => x.id === id);
  if (item) Object.assign(item, patch);
}
