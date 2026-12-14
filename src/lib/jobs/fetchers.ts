export interface NormalizedJob {
  externalId: string;
  platform: "greenhouse" | "lever" | "ashby" | "remotive" | "arbeitnow" | "himalayas";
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
}

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 7000): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json", "User-Agent": "AutoApply-OpenSource/1.0" },
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchRemotiveJobs(query: string): Promise<NormalizedJob[]> {
  const url = `https://remotive.com/api/remote-jobs?search=${encodeURIComponent(query)}&limit=25`;
  const data = (await fetchJsonWithTimeout(url)) as { jobs?: Array<Record<string, unknown>> } | null;
  if (!data?.jobs) return [];

  return data.jobs.slice(0, 25).map((j) => ({
    externalId: `remotive:${j.id}`,
    platform: "remotive",
    company: String(j.company_name || "Unknown"),
    title: String(j.title || "Role"),
    location: String(j.candidate_required_location || "Remote"),
    remote: true,
    url: String(j.url || ""),
    applyUrl: String(j.url || ""),
    description: stripHtml(String(j.description || "")).slice(0, 4000),
    salary: j.salary ? String(j.salary) : undefined,
    tags: Array.isArray(j.tags) ? j.tags.map(String) : [],
    postedAt: j.publication_date ? new Date(String(j.publication_date)) : undefined,
  }));
}

export async function fetchArbeitnowJobs(): Promise<NormalizedJob[]> {
  const data = (await fetchJsonWithTimeout("https://www.arbeitnow.com/api/job-board-api")) as {
    data?: Array<Record<string, unknown>>;
  } | null;
  if (!data?.data) return [];

  return data.data.slice(0, 30).map((j) => ({
    externalId: `arbeitnow:${j.slug}`,
    platform: "arbeitnow",
    company: String(j.company_name || "Unknown"),
    title: String(j.title || "Role"),
    location: String(j.location || "Remote"),
    remote: Boolean(j.remote),
    url: String(j.url || ""),
    applyUrl: String(j.url || ""),
    description: stripHtml(String(j.description || "")).slice(0, 4000),
    tags: Array.isArray(j.tags) ? j.tags.map(String) : [],
    postedAt: typeof j.created_at === "number" ? new Date(j.created_at * 1000) : undefined,
  }));
}

export async function fetchHimalayasJobs(): Promise<NormalizedJob[]> {
  const data = (await fetchJsonWithTimeout("https://himalayas.app/jobs/api?limit=25")) as {
    jobs?: Array<Record<string, unknown>>;
  } | null;
  if (!data?.jobs) return [];

  return data.jobs.slice(0, 25).map((j) => ({
    externalId: `himalayas:${j.guid || j.slug || j.title}`,
    platform: "himalayas",
    company: String(j.companyName || "Unknown"),
    title: String(j.title || "Role"),
    location: Array.isArray(j.locationRestrictions) && j.locationRestrictions.length > 0
      ? j.locationRestrictions.join(", ")
      : "Remote",
    remote: true,
    url: String(j.applicationLink || j.guid || ""),
    applyUrl: String(j.applicationLink || j.guid || ""),
    description: stripHtml(String(j.description || j.excerpt || "")).slice(0, 4000),
    salary: j.minSalary && j.maxSalary ? `${j.minSalary}-${j.maxSalary} ${j.currency || "USD"}` : undefined,
    tags: Array.isArray(j.categories) ? j.categories.map(String) : [],
    postedAt: j.pubDate ? new Date(Number(j.pubDate) * 1000) : undefined,
  }));
}

export async function fetchGreenhouseBoard(slug: string): Promise<NormalizedJob[]> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(slug)}/jobs?content=true`;
  const data = (await fetchJsonWithTimeout(url)) as { jobs?: Array<Record<string, unknown>> } | null;
  if (!data?.jobs) return [];

  return data.jobs.slice(0, 25).map((j) => {
    const locObj = j.location as { name?: string } | undefined;
    const loc = locObj?.name || "Remote / Onsite";
    const jobUrl = String(j.absolute_url || "");
    return {
      externalId: `greenhouse:${slug}:${j.id}`,
      platform: "greenhouse",
      company: slug.charAt(0).toUpperCase() + slug.slice(1),
      title: String(j.title || "Role"),
      location: loc,
      remote: loc.toLowerCase().includes("remote"),
      url: jobUrl,
      applyUrl: `${jobUrl}#app`,
      description: stripHtml(String(j.content || "")).slice(0, 4000),
      tags: [],
      postedAt: j.updated_at ? new Date(String(j.updated_at)) : undefined,
    };
  });
}

export async function fetchLeverBoard(slug: string): Promise<NormalizedJob[]> {
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(slug)}?mode=json`;
  const data = (await fetchJsonWithTimeout(url)) as Array<Record<string, unknown>> | null;
  if (!Array.isArray(data)) return [];

  return data.slice(0, 25).map((j) => {
    const cats = j.categories as { location?: string; team?: string } | undefined;
    const loc = cats?.location || "Remote / Onsite";
    const hostedUrl = String(j.hostedUrl || "");
    const applyUrl = String(j.applyUrl || (hostedUrl ? `${hostedUrl}/apply` : ""));
    return {
      externalId: `lever:${slug}:${j.id}`,
      platform: "lever",
      company: slug.charAt(0).toUpperCase() + slug.slice(1),
      title: String(j.text || "Role"),
      location: loc,
      remote: loc.toLowerCase().includes("remote"),
      url: hostedUrl,
      applyUrl,
      description: stripHtml(String(j.descriptionPlain || j.description || "")).slice(0, 4000),
      tags: cats?.team ? [cats.team] : [],
      postedAt: typeof j.createdAt === "number" ? new Date(j.createdAt) : undefined,
    };
  });
}

export async function fetchAshbyBoard(slug: string): Promise<NormalizedJob[]> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(slug)}`;
  const data = (await fetchJsonWithTimeout(url)) as { jobs?: Array<Record<string, unknown>> } | null;
  if (!data?.jobs) return [];

  return data.jobs.slice(0, 25).map((j) => {
    const loc = String(j.location || "Remote / Onsite");
    const jobUrl = String(j.jobUrl || "");
    return {
      externalId: `ashby:${slug}:${j.id}`,
      platform: "ashby",
      company: slug.charAt(0).toUpperCase() + slug.slice(1),
      title: String(j.title || "Role"),
      location: loc,
      remote: Boolean(j.isRemote) || loc.toLowerCase().includes("remote"),
      url: jobUrl,
      applyUrl: String(j.applyUrl || jobUrl),
      description: stripHtml(String(j.descriptionPlain || j.descriptionHtml || "")).slice(0, 4000),
      tags: j.department ? [String(j.department)] : [],
      postedAt: j.publishedAt ? new Date(String(j.publishedAt)) : undefined,
    };
  });
}

const DEFAULT_GREENHOUSE_SLUGS = ["stripe", "vercel", "figma", "gitlab", "cloudflare", "discord"];
const DEFAULT_LEVER_SLUGS = ["plaid", "wealthfront", "spotify"];
const DEFAULT_ASHBY_SLUGS = ["linear", "replit", "vanta", "perplexity"];

export async function discoverRealJobs(
  targetRoles: string[],
  customBoards: Array<{ platform: "greenhouse" | "lever" | "ashby"; slug: string }> = []
): Promise<NormalizedJob[]> {
  const primaryQuery = targetRoles[0] || "Software Engineer";

  const ghSlugs = new Set([
    ...DEFAULT_GREENHOUSE_SLUGS,
    ...customBoards.filter((b) => b.platform === "greenhouse").map((b) => b.slug),
  ]);
  const leverSlugs = new Set([
    ...DEFAULT_LEVER_SLUGS,
    ...customBoards.filter((b) => b.platform === "lever").map((b) => b.slug),
  ]);
  const ashbySlugs = new Set([
    ...DEFAULT_ASHBY_SLUGS,
    ...customBoards.filter((b) => b.platform === "ashby").map((b) => b.slug),
  ]);

  const tasks: Promise<NormalizedJob[]>[] = [
    fetchRemotiveJobs(primaryQuery),
    fetchArbeitnowJobs(),
    fetchHimalayasJobs(),
    ...Array.from(ghSlugs).map((s) => fetchGreenhouseBoard(s)),
    ...Array.from(leverSlugs).map((s) => fetchLeverBoard(s)),
    ...Array.from(ashbySlugs).map((s) => fetchAshbyBoard(s)),
  ];

  const results = await Promise.allSettled(tasks);
  const allJobs: NormalizedJob[] = [];
  const seen = new Set<string>();

  for (const r of results) {
    if (r.status === "fulfilled") {
      for (const job of r.value) {
        if (job.url && !seen.has(job.externalId)) {
          seen.add(job.externalId);
          allJobs.push(job);
        }
      }
    }
  }

  return allJobs;
}
