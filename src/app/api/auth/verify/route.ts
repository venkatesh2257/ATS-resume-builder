import { NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import { db, isDbConfigured } from "@/db";
import { users } from "@/db/schema";

export async function GET(req: Request) {
  if (!isDbConfigured) {
    return NextResponse.redirect(new URL("/login?error=Database+not+configured", req.url));
  }

  const { searchParams } = new URL(req.url);
  const token = searchParams.get("token");

  if (!token) {
    return NextResponse.redirect(new URL("/login?error=Invalid+verification+link", req.url));
  }

  const user = await db.query.users.findFirst({
    where: (u, { eq }) => eq(u.verificationToken, token),
  });

  if (!user) {
    return NextResponse.redirect(new URL("/login?error=Verification+link+is+invalid+or+already+used", req.url));
  }

  if (user.verificationExpires && user.verificationExpires < new Date()) {
    return NextResponse.redirect(new URL("/login?error=Verification+link+expired.+Please+register+again.", req.url));
  }

  await db
    .update(users)
    .set({
      emailVerified: new Date(),
      verificationToken: null,
      verificationExpires: null,
    })
    .where(eq(users.id, user.id));

  return NextResponse.redirect(
    new URL("/login?success=Email+verified!+You+can+now+sign+in+with+your+email+and+password.", req.url)
  );
}
