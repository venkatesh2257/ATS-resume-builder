import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, isDbConfigured } from "@/db";
import { users } from "@/db/schema";
import { generateVerificationToken, hashPassword } from "@/lib/password";
import { isSmtpConfigured, sendVerificationEmail } from "@/lib/mailer";

export async function POST(req: Request) {
  if (!isDbConfigured) {
    return NextResponse.json({ error: "Database is not configured." }, { status: 500 });
  }

  try {
    const body = await req.json();
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";

    if (!name || name.length < 2) {
      return NextResponse.json({ error: "Please enter your full name." }, { status: 400 });
    }
    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
    }
    if (password.length < 8) {
      return NextResponse.json({ error: "Password must be at least 8 characters long." }, { status: 400 });
    }

    const existing = await db.query.users.findFirst({
      where: (u, { eq }) => eq(u.email, email),
    });

    if (existing && existing.emailVerified) {
      return NextResponse.json(
        { error: "An account with this email already exists. Please sign in with your password." },
        { status: 409 }
      );
    }

    const passwordHash = hashPassword(password);
    const token = generateVerificationToken();
    const expires = new Date(Date.now() + 24 * 60 * 60 * 1000);

    if (existing) {
      await db
        .update(users)
        .set({
          name,
          passwordHash,
          verificationToken: token,
          verificationExpires: expires,
        })
        .where(eq(users.id, existing.id));
    } else {
      await db.insert(users).values({
        name,
        email,
        passwordHash,
        verificationToken: token,
        verificationExpires: expires,
      });
    }

    const baseUrl = process.env.NEXTAUTH_URL || new URL(req.url).origin;
    const verifyUrl = `${baseUrl}/api/auth/verify?token=${encodeURIComponent(token)}`;
    const sent = await sendVerificationEmail(email, name, verifyUrl);

    if (sent) {
      return NextResponse.json({
        ok: true,
        emailSent: true,
        message: "Verification email sent! Please check your inbox and click the link before signing in.",
      });
    }

    return NextResponse.json({
      ok: true,
      emailSent: false,
      verifyUrl: !isSmtpConfigured() ? verifyUrl : undefined,
      message:
        "Account created! SMTP email server is not configured yet — use the verification link below to activate your account, then sign in with your password.",
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Registration failed";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
