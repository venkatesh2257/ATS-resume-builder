import { NextResponse } from "next/server";
import { auth } from "@/auth";
import { extractResumeText, parseResumeProfile } from "@/lib/resume-parser";
import { getActiveResume, saveResume } from "@/lib/store";

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const resume = await getActiveResume(session.user.id);
  if (!resume) {
    return NextResponse.json({ resume: null });
  }
  return NextResponse.json({
    resume: {
      id: resume.id,
      fileName: resume.fileName,
      fileType: resume.fileType,
      profile: resume.profile,
      createdAt: resume.createdAt,
    },
  });
}

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Please upload a PDF, DOCX, or TXT resume file." }, { status: 400 });
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json({ error: "File too large (max 5 MB)." }, { status: 400 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const rawText = await extractResumeText(buffer, file.name);

    if (!rawText || rawText.length < 30) {
      return NextResponse.json(
        { error: "Could not extract readable text from this resume. Please upload a text-based PDF or DOCX." },
        { status: 400 }
      );
    }

    const profile = await parseResumeProfile(
      rawText,
      session.user.name || "",
      session.user.email || ""
    );

    const saved = await saveResume({
      userId: session.user.id,
      fileName: file.name,
      fileType: file.type || "application/pdf",
      fileBase64: buffer.toString("base64"),
      rawText,
      profile,
      isActive: true,
    });

    return NextResponse.json({
      resume: {
        id: saved.id,
        fileName: saved.fileName,
        fileType: saved.fileType,
        profile: saved.profile,
        createdAt: saved.createdAt,
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Resume upload failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
