import { NextResponse } from "next/server";
import { isDbConfigured } from "@/db";

export async function GET() {
  const workerUrl = process.env.WORKER_URL;
  let workerOk = false;
  if (workerUrl) {
    try {
      const res = await fetch(`${workerUrl}/health`, { signal: AbortSignal.timeout(2500) });
      workerOk = res.ok;
    } catch {
      workerOk = false;
    }
  }

  return NextResponse.json({
    ok: true,
    database: isDbConfigured ? "postgres" : "in-memory-demo",
    worker: workerUrl ? (workerOk ? "online" : "unreachable") : "not-configured",
    oauth: {
      google: Boolean(process.env.AUTH_GOOGLE_ID),
      github: Boolean(process.env.AUTH_GITHUB_ID),
      linkedin: Boolean(process.env.AUTH_LINKEDIN_ID),
    },
  });
}
