import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import GitHub from "next-auth/providers/github";
import LinkedIn from "next-auth/providers/linkedin";
import Credentials from "next-auth/providers/credentials";
import { DrizzleAdapter } from "@auth/drizzle-adapter";
import { db, isDbConfigured } from "@/db";
import { accounts, sessions, users, verificationTokens } from "@/db/schema";

const providers = [];

if (process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET) {
  providers.push(
    Google({
      clientId: process.env.AUTH_GOOGLE_ID,
      clientSecret: process.env.AUTH_GOOGLE_SECRET,
      allowDangerousEmailAccountLinking: true,
    })
  );
}

if (process.env.AUTH_GITHUB_ID && process.env.AUTH_GITHUB_SECRET) {
  providers.push(
    GitHub({
      clientId: process.env.AUTH_GITHUB_ID,
      clientSecret: process.env.AUTH_GITHUB_SECRET,
      allowDangerousEmailAccountLinking: true,
    })
  );
}

if (process.env.AUTH_LINKEDIN_ID && process.env.AUTH_LINKEDIN_SECRET) {
  providers.push(
    LinkedIn({
      clientId: process.env.AUTH_LINKEDIN_ID,
      clientSecret: process.env.AUTH_LINKEDIN_SECRET,
      allowDangerousEmailAccountLinking: true,
    })
  );
}

// Always keep a lightweight open-access email sign-in fallback if OAuth keys aren't configured yet
providers.push(
  Credentials({
    id: "guest-email",
    name: "Quick Email Sign-In",
    credentials: {
      email: { label: "Email", type: "email", placeholder: "you@example.com" },
      name: { label: "Full Name", type: "text", placeholder: "Your Name" },
    },
    async authorize(credentials) {
      const email = typeof credentials?.email === "string" ? credentials.email.trim().toLowerCase() : "";
      const name = typeof credentials?.name === "string" ? credentials.name.trim() : "Job Seeker";
      if (!email || !email.includes("@")) return null;

      if (isDbConfigured && db) {
        const existing = await db.query.users.findFirst({
          where: (u, { eq }) => eq(u.email, email),
        });
        if (existing) return existing;
        const [created] = await db
          .insert(users)
          .values({ email, name: name || email.split("@")[0] })
          .returning();
        return created;
      }

      return { id: email, email, name: name || email.split("@")[0] };
    },
  })
);

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: isDbConfigured
    ? DrizzleAdapter(db, {
        usersTable: users,
        accountsTable: accounts,
        sessionsTable: sessions,
        verificationTokensTable: verificationTokens,
      })
    : undefined,
  session: { strategy: "jwt" },
  pages: {
    signIn: "/login",
  },
  providers,
  callbacks: {
    async jwt({ token, user }) {
      if (user?.id) {
        token.id = user.id;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user && token.id) {
        session.user.id = token.id as string;
      }
      return session;
    },
  },
});
