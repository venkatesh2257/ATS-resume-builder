"use client";

import React, { useEffect, useState } from "react";
import {
  Upload,
  Search,
  Bot,
  CheckCircle2,
  ExternalLink,
  AlertCircle,
  Sparkles,
  Settings,
  Briefcase,
  FileText,
  Loader2,
  LogOut,
  Play,
} from "lucide-react";

interface Profile {
  fullName: string;
  email: string;
  phone: string;
  location: string;
  linkedinUrl: string;
  githubUrl: string;
  portfolioUrl: string;
  headline: string;
  targetRoles: string[];
  skills: string[];
  yearsExperience: number;
  summary: string;
}

interface DiscoveredJob {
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
  tags: string[];
  descriptionSnippet: string;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
}

interface ApplicationItem {
  id: string;
  matchScore: number;
  status: string;
  statusReason: string | null;
  workerLog?: string | null;
  coverLetter: string | null;
  createdAt: string;
  job?: {
    company: string;
    title: string;
    platform: string;
    location: string;
    applyUrl: string;
  };
}

interface SettingsState {
  enabled: boolean;
  minMatchScore: number;
  dailyLimit: number;
  remoteOnly: boolean;
  dryRun: boolean;
}

export default function DashboardClient({
  user,
  signOutAction,
}: {
  user: { name?: string | null; email?: string | null; image?: string | null };
  signOutAction: () => Promise<void>;
}) {
  const [resumeFileName, setResumeFileName] = useState<string | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [uploading, setUploading] = useState(false);

  const [roleQuery, setRoleQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [jobs, setJobs] = useState<DiscoveredJob[]>([]);
  const [totalDiscovered, setTotalDiscovered] = useState(0);

  const [applications, setApplications] = useState<ApplicationItem[]>([]);
  const [settings, setSettings] = useState<SettingsState>({
    enabled: false,
    minMatchScore: 60,
    dailyLimit: 15,
    remoteOnly: false,
    dryRun: false,
  });
  const [bulkRunning, setBulkRunning] = useState(false);
  const [submittingId, setSubmittingId] = useState<string | null>(null);
  const applying = bulkRunning || submittingId !== null;
  const [banner, setBanner] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [linkedinConnected, setLinkedinConnected] = useState(false);
  const [linkedinBusy, setLinkedinBusy] = useState<"connect" | "apply" | null>(null);
  const [linkedinLocation, setLinkedinLocation] = useState("");
  const [activeTab, setActiveTab] = useState<"jobs" | "applications" | "settings">("jobs");
  const [appFilter, setAppFilter] = useState<"all" | "needs_review" | "applied" | "skipped">("all");

  useEffect(() => {
    void loadInitial();
  }, []);

  // Auto-poll every 3s while any application is actively being submitted by the worker
  useEffect(() => {
    const hasApplying = applications.some((a) => a.status === "applying");
    if (!hasApplying) return;
    const timer = setInterval(() => {
      void loadInitial();
    }, 3000);
    return () => clearInterval(timer);
  }, [applications]);

  async function loadInitial() {
    const [resResume, resApps, resLi] = await Promise.all([
      fetch("/api/resume"),
      fetch("/api/applications"),
      fetch("/api/linkedin"),
    ]);
    if (resResume.ok) {
      const d = await resResume.json();
      if (d.resume) {
        setResumeFileName(d.resume.fileName);
        setProfile(d.resume.profile);
      }
    }
    if (resApps.ok) {
      const d = await resApps.json();
      setApplications(d.applications || []);
      if (d.settings) setSettings(d.settings);
    }
    if (resLi.ok) {
      const d = await resLi.json();
      setLinkedinConnected(Boolean(d.connected));
    }
  }

  async function handleConnectLinkedIn() {
    setLinkedinBusy("connect");
    setBanner({ type: "ok", text: "Opening LinkedIn login window — please sign in and reach your LinkedIn feed." });
    try {
      const res = await fetch("/api/linkedin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "connect" }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to connect LinkedIn");
      setLinkedinConnected(Boolean(data.connected));
      setBanner({
        type: data.connected ? "ok" : "err",
        text: data.message || (data.connected ? "LinkedIn connected!" : "LinkedIn login not completed."),
      });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Failed to connect LinkedIn" });
    } finally {
      setLinkedinBusy(null);
    }
  }

  async function handleRunLinkedInEasyApply() {
    setLinkedinBusy("apply");
    setBanner({ type: "ok", text: "Running LinkedIn Easy Apply in local browser — watch the Chromium window..." });
    try {
      const res = await fetch("/api/linkedin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "apply",
          keywords: roleQuery.trim() || profile?.targetRoles?.[0] || "Software Engineer",
          location: linkedinLocation.trim(),
          limit: settings.dailyLimit,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "LinkedIn Easy Apply failed");
      await loadInitial();
      setActiveTab("applications");
      setBanner({
        type: "ok",
        text: `LinkedIn Easy Apply finished: ${data.appliedCount} applied, ${data.reviewCount} need manual review (out of ${data.total} jobs).`,
      });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "LinkedIn Easy Apply failed" });
    } finally {
      setLinkedinBusy(null);
    }
  }

  async function handleResumeUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setBanner(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/resume", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setResumeFileName(data.resume.fileName);
      setProfile(data.resume.profile);
      setBanner({ type: "ok", text: `Parsed "${data.resume.fileName}" — ready to search real jobs!` });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Upload failed" });
    } finally {
      setUploading(false);
    }
  }

  async function handleDiscoverJobs() {
    setSearching(true);
    setBanner(null);
    try {
      const res = await fetch("/api/jobs/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: roleQuery }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Job search failed");
      setJobs(data.jobs || []);
      setTotalDiscovered(data.totalDiscovered || 0);
      setActiveTab("jobs");
      setBanner({
        type: "ok",
        text: `Discovered ${data.totalDiscovered} live jobs across Greenhouse, Lever, Ashby, Remotive, Arbeitnow & Himalayas.`,
      });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Job search failed" });
    } finally {
      setSearching(false);
    }
  }

  async function handleAutoApply(targetJobs: DiscoveredJob[]) {
    if (targetJobs.length === 0) return;
    setBulkRunning(true);
    setBanner(null);
    try {
      const res = await fetch("/api/applications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobs: targetJobs }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Auto-apply failed");
      await loadInitial();
      setActiveTab("applications");
      setBanner({
        type: "ok",
        text: `Processed ${data.applications?.length || 0} autonomous application(s). Check the Applications tab for live status.`,
      });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Auto-apply failed" });
    } finally {
      setBulkRunning(false);
    }
  }

  async function saveSettings(patch: Partial<SettingsState>) {
    const next = { ...settings, ...patch };
    setSettings(next);
    await fetch("/api/applications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
  }

  async function handleApplicationAction(id: string, action: "mark_applied" | "skip" | "approve_submit") {
    setSubmittingId(id);
    setBanner(null);
    try {
      const res = await fetch(`/api/applications/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const rawText = await res.text();
      let data: { error?: string; status?: string; reason?: string } = {};
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { error: rawText.slice(0, 140) || `HTTP ${res.status}` };
      }
      if (!res.ok) throw new Error(data.error || `Action failed (HTTP ${res.status})`);
      await loadInitial();
      setBanner({
        type: data.status === "applied" || action !== "approve_submit" ? "ok" : "err",
        text:
          action === "mark_applied"
            ? "Marked application as Applied."
            : action === "skip"
            ? "Application skipped."
            : `Worker result: ${data.status} — ${data.reason || ""}`,
      });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Action failed" });
    } finally {
      setSubmittingId(null);
    }
  }

  async function handleBulkReviewAction(action: "mark_applied" | "skip" | "approve_submit") {
    const pending = applications.filter((a) => a.status === "needs_review" || a.status === "queued");
    if (pending.length === 0) return;
    setBulkRunning(true);
    setBanner(null);
    let appliedCount = 0;
    let reviewCount = 0;
    let errorCount = 0;
    let lastError = "";
    try {
      for (const app of pending) {
        setSubmittingId(app.id);
        const res = await fetch(`/api/applications/${app.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action }),
        });
        if (res.ok) {
          const d = await res.json().catch(() => ({}));
          if (d.status === "applied") appliedCount++;
          else reviewCount++;
        } else {
          errorCount++;
          const errTxt = await res.text().catch(() => "");
          lastError = errTxt.slice(0, 100) || `HTTP ${res.status}`;
        }
      }
      await loadInitial();
      setBanner({
        type: errorCount > 0 && appliedCount === 0 ? "err" : "ok",
        text:
          action === "approve_submit"
            ? `Bulk run finished: ${appliedCount} submitted, ${reviewCount} need manual review${errorCount ? `, ${errorCount} failed (${lastError})` : ""}.`
            : `Updated ${pending.length} application(s).`,
      });
    } catch (err) {
      setBanner({ type: "err", text: err instanceof Error ? err.message : "Bulk action failed" });
    } finally {
      setBulkRunning(false);
      setSubmittingId(null);
    }
  }

  const highMatchJobs = jobs.filter((j) => j.matchScore >= settings.minMatchScore);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      {/* Top Navbar */}
      <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-zinc-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
              <Bot className="h-5 w-5" />
            </div>
            <div>
              <span className="font-bold tracking-tight text-white">AutoApply Open</span>
              <span className="ml-2 hidden rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-400 sm:inline-block">
                100% Real Platforms
              </span>
            </div>
          </div>

          <div className="flex items-center gap-4">
            <div className="text-right hidden sm:block">
              <p className="text-sm font-medium text-white">{user.name || "Candidate"}</p>
              <p className="text-xs text-zinc-400">{user.email}</p>
            </div>
            <form action={signOutAction}>
              <button
                type="submit"
                className="flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-zinc-800 cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" /> Sign Out
              </button>
            </form>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
        {banner && (
          <div
            className={`sticky top-16 z-30 flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg backdrop-blur ${
              banner.type === "ok"
                ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-200"
                : "border-red-500/40 bg-red-950/90 text-red-200"
            }`}
          >
            {banner.type === "ok" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
            <span>{banner.text}</span>
          </div>
        )}

        {/* Top Grid: Resume Upload + Parsed Profile + Quick Action */}
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Upload Card */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-white flex items-center gap-2">
                <FileText className="h-4 w-4 text-emerald-400" /> 1. Your Resume
              </h2>
              {resumeFileName && (
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-xs text-emerald-400">
                  Active
                </span>
              )}
            </div>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-zinc-700 bg-zinc-950/60 p-6 text-center transition hover:border-emerald-500/60">
              {uploading ? (
                <Loader2 className="h-7 w-7 animate-spin text-emerald-400" />
              ) : (
                <Upload className="h-7 w-7 text-zinc-400" />
              )}
              <span className="mt-2 text-sm font-medium text-zinc-200">
                {uploading ? "Parsing resume..." : resumeFileName ? `Replace: ${resumeFileName}` : "Upload PDF, DOCX, or TXT"}
              </span>
              <span className="mt-1 text-xs text-zinc-500">Max 5MB • Extracts roles, skills & contact info</span>
              <input type="file" accept=".pdf,.docx,.txt,.md" className="hidden" onChange={handleResumeUpload} />
            </label>
          </div>

          {/* Parsed Profile Card */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-3 lg:col-span-2">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-emerald-400" /> 2. Extracted Target Roles & Skills
              </h2>
              {profile && <span className="text-xs text-zinc-400">{profile.yearsExperience}+ yrs exp</span>}
            </div>

            {profile ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-semibold text-white">{profile.fullName}</span>
                  <span className="text-zinc-500">•</span>
                  <span className="text-emerald-400">{profile.headline}</span>
                  {profile.email && (
                    <>
                      <span className="text-zinc-500">•</span>
                      <span className="text-zinc-400 text-xs">{profile.email}</span>
                    </>
                  )}
                </div>

                <div>
                  <p className="text-xs uppercase tracking-wider text-zinc-500 mb-1.5">Target Roles</p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.targetRoles.map((r) => (
                      <span key={r} className="rounded-lg bg-zinc-800 px-2.5 py-1 text-xs font-medium text-zinc-200">
                        {r}
                      </span>
                    ))}
                  </div>
                </div>

                <div>
                  <p className="text-xs uppercase tracking-wider text-zinc-500 mb-1.5">Skills ({profile.skills.length})</p>
                  <div className="flex flex-wrap gap-1.5">
                    {profile.skills.slice(0, 16).map((s) => (
                      <span key={s} className="rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-xs text-zinc-300">
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex h-28 items-center justify-center rounded-xl border border-zinc-800/80 bg-zinc-950/40 text-sm text-zinc-500">
                Upload your resume on the left to automatically extract your roles and skills.
              </div>
            )}
          </div>
        </div>

        {/* Search & Autonomous Apply Bar */}
        <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              type="text"
              value={roleQuery}
              onChange={(e) => setRoleQuery(e.target.value)}
              placeholder="Optional role override (e.g. Full Stack Engineer, AI Engineer)..."
              className="w-full rounded-xl border border-zinc-800 bg-zinc-950 py-2.5 pl-10 pr-4 text-sm text-white placeholder-zinc-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            onClick={handleDiscoverJobs}
            disabled={!profile || searching}
            className="flex items-center justify-center gap-2 rounded-xl bg-zinc-100 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-40 cursor-pointer"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            {searching ? "Searching Real Platforms..." : "Search Real Jobs"}
          </button>
          <button
            onClick={() => handleAutoApply(highMatchJobs.slice(0, settings.dailyLimit))}
            disabled={highMatchJobs.length === 0 || applying}
            className="flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
          >
            {applying ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            Auto-Apply Top {Math.min(highMatchJobs.length, settings.dailyLimit)} Matches
          </button>
        </div>

        {/* LinkedIn Easy Apply Bar */}
        <div className="flex flex-col gap-3 rounded-2xl border border-sky-500/30 bg-sky-950/20 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-md bg-sky-500/20 px-2 py-0.5 text-xs font-bold text-sky-300">in</span>
            <div>
              <p className="text-sm font-semibold text-white">LinkedIn Easy Apply (Local Bot)</p>
              <p className="text-xs text-zinc-400">
                Status:{" "}
                <span className={linkedinConnected ? "font-semibold text-emerald-400" : "font-semibold text-amber-400"}>
                  {linkedinConnected ? "Connected" : "Not Connected"}
                </span>
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={linkedinLocation}
              onChange={(e) => setLinkedinLocation(e.target.value)}
              placeholder="Location (e.g. Remote, India)"
              className="rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-white placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
            />
            <button
              onClick={handleConnectLinkedIn}
              disabled={linkedinBusy !== null}
              className="rounded-xl border border-sky-500/40 bg-sky-500/15 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 disabled:opacity-40 cursor-pointer"
            >
              {linkedinBusy === "connect" ? "Waiting for Login..." : linkedinConnected ? "Reconnect LinkedIn" : "Connect LinkedIn"}
            </button>
            <button
              onClick={handleRunLinkedInEasyApply}
              disabled={!profile || !linkedinConnected || linkedinBusy !== null}
              className="flex items-center gap-1.5 rounded-xl bg-sky-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-40 cursor-pointer"
            >
              {linkedinBusy === "apply" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {linkedinBusy === "apply" ? "Applying on LinkedIn..." : "Auto-Apply LinkedIn Easy Apply"}
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center gap-2 border-b border-zinc-800 pb-2">
          <button
            onClick={() => setActiveTab("jobs")}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium cursor-pointer ${
              activeTab === "jobs" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Briefcase className="h-4 w-4" /> Real Jobs ({jobs.length}{totalDiscovered ? ` / ${totalDiscovered}` : ""})
          </button>
          <button
            onClick={() => setActiveTab("applications")}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium cursor-pointer ${
              activeTab === "applications" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Bot className="h-4 w-4" /> Autonomous Applications ({applications.length})
          </button>
          <button
            onClick={() => setActiveTab("settings")}
            className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium cursor-pointer ${
              activeTab === "settings" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Settings className="h-4 w-4" /> Auto-Apply Settings
          </button>
        </div>

        {/* Tab Content */}
        {activeTab === "jobs" && (
          <div className="grid gap-4">
            {jobs.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-12 text-center text-sm text-zinc-400">
                Upload your resume and click <strong className="text-white">Search Real Jobs</strong> to pull live openings from Greenhouse, Lever, Ashby, Remotive, Arbeitnow, and Himalayas.
              </div>
            ) : (
              jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex flex-col justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-zinc-800 px-2 py-0.5 text-[11px] font-semibold uppercase text-zinc-300">
                        {job.platform}
                      </span>
                      <span className="text-sm font-medium text-emerald-400">{job.company}</span>
                      <span className="text-xs text-zinc-500">• {job.location}</span>
                      {job.salary && <span className="text-xs text-zinc-400">• {job.salary}</span>}
                    </div>
                    <h3 className="text-base font-semibold text-white">{job.title}</h3>
                    <p className="text-xs text-zinc-400 line-clamp-2">{job.descriptionSnippet}</p>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {job.matchedSkills.slice(0, 6).map((s) => (
                        <span key={s} className="rounded bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-300">
                          ✓ {s}
                        </span>
                      ))}
                      {job.missingSkills.slice(0, 3).map((s) => (
                        <span key={s} className="rounded bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-400">
                          + {s}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-center rounded-xl border border-zinc-800 bg-zinc-950 px-3 py-2">
                      <div className="text-lg font-bold text-emerald-400">{job.matchScore}%</div>
                      <div className="text-[10px] uppercase text-zinc-500">Match</div>
                    </div>
                    <button
                      onClick={() => handleAutoApply([job])}
                      disabled={applying}
                      className="rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
                    >
                      Auto-Apply
                    </button>
                    <a
                      href={job.applyUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-zinc-700 p-2.5 text-zinc-300 hover:bg-zinc-800"
                      title="Open Original Job Posting"
                    >
                      <ExternalLink className="h-4 w-4" />
                    </a>
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "applications" && (
          <div className="space-y-4">
            {/* Stage Filter Pills */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {(["all", "needs_review", "applied", "skipped"] as const).map((f) => {
                  const count =
                    f === "all"
                      ? applications.length
                      : applications.filter((a) => a.status === f).length;
                  return (
                    <button
                      key={f}
                      onClick={() => setAppFilter(f)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                        appFilter === f
                          ? "bg-zinc-100 text-zinc-950"
                          : "border border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-white"
                      }`}
                    >
                      {f.replace("_", " ")} ({count})
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Distinct Bulk Queue Bar */}
            {applications.some((a) => a.status === "needs_review" || a.status === "queued") && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/30 bg-indigo-950/25 px-4 py-3">
                <div className="text-xs text-indigo-200">
                  <span className="font-semibold">Bulk Queue Control:</span>{" "}
                  {applications.filter((a) => a.status === "needs_review" || a.status === "queued").length} pending job(s)
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    onClick={() => handleBulkReviewAction("approve_submit")}
                    disabled={applying}
                    className="rounded-lg bg-indigo-500 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-400 disabled:opacity-40 cursor-pointer"
                  >
                    Auto-Submit All Pending
                  </button>
                  <button
                    onClick={() => handleBulkReviewAction("mark_applied")}
                    disabled={applying}
                    className="rounded-lg border border-indigo-400/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-medium text-indigo-200 hover:bg-indigo-500/20 disabled:opacity-40 cursor-pointer"
                  >
                    Mark All Applied
                  </button>
                  <button
                    onClick={() => handleBulkReviewAction("skip")}
                    disabled={applying}
                    className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-400 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                  >
                    Dismiss All
                  </button>
                </div>
              </div>
            )}
            {applications.filter((a) => appFilter === "all" || a.status === appFilter).length === 0 ? (
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-12 text-center text-sm text-zinc-400">
                No applications in this stage yet.
              </div>
            ) : (
              applications
                .filter((a) => appFilter === "all" || a.status === appFilter)
                .map((app) => (
                <div key={app.id} className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="text-sm font-semibold text-white">
                        {app.job?.title || "Role"} — {app.job?.company || "Company"}
                      </span>
                      <span className="ml-2 text-xs text-zinc-400">({app.matchScore}% match)</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase ${
                          app.status === "applied"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : app.status === "applying"
                            ? "bg-sky-500/20 text-sky-300 animate-pulse"
                            : app.status === "needs_review"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-zinc-800 text-zinc-300"
                        }`}
                      >
                        {app.status === "applying" ? "applying..." : app.status}
                      </span>
                      {(app.status === "needs_review" || app.status === "queued") && (
                        <>
                          <button
                            onClick={() => handleApplicationAction(app.id, "approve_submit")}
                            disabled={bulkRunning || submittingId === app.id}
                            className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-40 cursor-pointer"
                          >
                            {submittingId === app.id ? "Submitting..." : "Submit This Job"}
                          </button>
                          <button
                            onClick={() => handleApplicationAction(app.id, "mark_applied")}
                            disabled={bulkRunning || submittingId === app.id}
                            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40 cursor-pointer"
                          >
                            Mark Applied
                          </button>
                          <button
                            onClick={() => handleApplicationAction(app.id, "skip")}
                            disabled={bulkRunning || submittingId === app.id}
                            className="rounded-lg border border-zinc-700 px-2.5 py-1 text-xs font-medium text-zinc-400 hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                          >
                            Skip
                          </button>
                        </>
                      )}
                      {app.job?.applyUrl && (
                        <a
                          href={app.job.applyUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-emerald-400 hover:underline flex items-center gap-1"
                        >
                          Open Form <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </div>
                  {app.statusReason && <p className="text-xs text-zinc-400">{app.statusReason}</p>}
                  {app.workerLog && (
                    <details className="text-xs text-zinc-400 pt-1">
                      <summary className="cursor-pointer text-zinc-400 hover:text-white">View robot log</summary>
                      <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-zinc-950 p-3 font-mono text-[11px] text-zinc-400">
                        {app.workerLog}
                      </pre>
                    </details>
                  )}
                  {app.coverLetter && (
                    <details className="text-xs text-zinc-400 pt-1">
                      <summary className="cursor-pointer text-zinc-300 hover:text-white">View tailored cover note</summary>
                      <pre className="mt-2 whitespace-pre-wrap rounded-xl bg-zinc-950 p-3 font-sans text-zinc-300">
                        {app.coverLetter}
                      </pre>
                    </details>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === "settings" && (
          <div className="max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900/50 p-6 space-y-5">
            <h3 className="font-semibold text-white">Autonomous Pipeline Controls</h3>

            <label className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-white">Enable Daily Autonomous Cron</p>
                <p className="text-xs text-zinc-400">Automatically search and queue matching jobs daily</p>
              </div>
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => saveSettings({ enabled: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-white">Remote Jobs Only</p>
                <p className="text-xs text-zinc-400">Filter out onsite-only roles</p>
              </div>
              <input
                type="checkbox"
                checked={settings.remoteOnly}
                onChange={(e) => saveSettings({ remoteOnly: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <label className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-white">Dry-Run Mode (Fill without submitting)</p>
                <p className="text-xs text-zinc-400">Test the Playwright worker safely before live submissions</p>
              </div>
              <input
                type="checkbox"
                checked={settings.dryRun}
                onChange={(e) => saveSettings({ dryRun: e.target.checked })}
                className="h-4 w-4 accent-emerald-500"
              />
            </label>

            <div>
              <label className="block text-sm font-medium text-white mb-1">
                Minimum Match Score: {settings.minMatchScore}%
              </label>
              <input
                type="range"
                min={30}
                max={95}
                value={settings.minMatchScore}
                onChange={(e) => saveSettings({ minMatchScore: Number(e.target.value) })}
                className="w-full accent-emerald-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-white mb-1">
                Daily Application Cap: {settings.dailyLimit}
              </label>
              <input
                type="range"
                min={1}
                max={50}
                value={settings.dailyLimit}
                onChange={(e) => saveSettings({ dailyLimit: Number(e.target.value) })}
                className="w-full accent-emerald-500"
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
