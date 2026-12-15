import { NextResponse } from "next/server";
import { updateApplicationStatus } from "@/lib/store";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const secret = process.env.WORKER_SECRET || "";
  const headerSecret = req.headers.get("x-worker-secret") || "";
  if (secret && headerSecret !== secret) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await context.params;
  const body = await req.json().catch(() => ({}));
  const status = typeof body.status === "string" ? body.status : "needs_review";
  const reason = typeof body.reason === "string" ? body.reason : "Processed by Playwright worker";
  const log = typeof body.log === "string" ? body.log : null;
  const userId = typeof body.userId === "string" ? body.userId : "";

  await updateApplicationStatus(id, userId, {
    status,
    statusReason: reason,
    workerLog: log,
    appliedAt: status === "applied" ? new Date() : null,
  });

  return NextResponse.json({ ok: true });
}
