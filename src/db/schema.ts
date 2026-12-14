import {
  pgTable,
  text,
  timestamp,
  integer,
  boolean,
  jsonb,
  primaryKey,
  uuid,
} from "drizzle-orm/pg-core";
import type { AdapterAccountType } from "next-auth/adapters";

export const users = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name"),
  email: text("email").unique(),
  passwordHash: text("password_hash"),
  emailVerified: timestamp("emailVerified", { mode: "date" }),
  verificationToken: text("verification_token"),
  verificationExpires: timestamp("verification_expires", { mode: "date" }),
  image: text("image"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const accounts = pgTable(
  "account",
  {
    userId: text("userId")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    type: text("type").$type<AdapterAccountType>().notNull(),
    provider: text("provider").notNull(),
    providerAccountId: text("providerAccountId").notNull(),
    refresh_token: text("refresh_token"),
    access_token: text("access_token"),
    expires_at: integer("expires_at"),
    token_type: text("token_type"),
    scope: text("scope"),
    id_token: text("id_token"),
    session_state: text("session_state"),
  },
  (account) => [
    primaryKey({
      columns: [account.provider, account.providerAccountId],
    }),
  ]
);

export const sessions = pgTable("session", {
  sessionToken: text("sessionToken").primaryKey(),
  userId: text("userId")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  expires: timestamp("expires", { mode: "date" }).notNull(),
});

export const verificationTokens = pgTable(
  "verificationToken",
  {
    identifier: text("identifier").notNull(),
    token: text("token").notNull(),
    expires: timestamp("expires", { mode: "date" }).notNull(),
  },
  (verificationToken) => [
    primaryKey({
      columns: [verificationToken.identifier, verificationToken.token],
    }),
  ]
);

export interface ParsedResumeProfile {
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

export const resumes = pgTable("resumes", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  fileName: text("file_name").notNull(),
  fileType: text("file_type").notNull(),
  fileBase64: text("file_base64").notNull(),
  rawText: text("raw_text").notNull(),
  profile: jsonb("profile").$type<ParsedResumeProfile>().notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const autoApplySettings = pgTable("auto_apply_settings", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .unique()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").default(false).notNull(),
  minMatchScore: integer("min_match_score").default(60).notNull(),
  dailyLimit: integer("daily_limit").default(15).notNull(),
  remoteOnly: boolean("remote_only").default(false).notNull(),
  preferredLocations: jsonb("preferred_locations").$type<string[]>().default([]).notNull(),
  excludedCompanies: jsonb("excluded_companies").$type<string[]>().default([]).notNull(),
  customBoards: jsonb("custom_boards")
    .$type<Array<{ platform: "greenhouse" | "lever" | "ashby"; slug: string }>>()
    .default([])
    .notNull(),
  dryRun: boolean("dry_run").default(false).notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const jobs = pgTable("jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  externalId: text("external_id").notNull().unique(),
  platform: text("platform").notNull(), // greenhouse | lever | ashby | remotive | arbeitnow | himalayas
  company: text("company").notNull(),
  title: text("title").notNull(),
  location: text("location").notNull(),
  remote: boolean("remote").default(false).notNull(),
  url: text("url").notNull(),
  applyUrl: text("apply_url").notNull(),
  description: text("description").notNull(),
  salary: text("salary"),
  tags: jsonb("tags").$type<string[]>().default([]).notNull(),
  postedAt: timestamp("posted_at"),
  fetchedAt: timestamp("fetched_at").defaultNow().notNull(),
});

export const applications = pgTable("applications", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  jobId: uuid("job_id")
    .notNull()
    .references(() => jobs.id, { onDelete: "cascade" }),
  resumeId: uuid("resume_id").references(() => resumes.id, { onDelete: "set null" }),
  matchScore: integer("match_score").notNull(),
  matchedSkills: jsonb("matched_skills").$type<string[]>().default([]).notNull(),
  missingSkills: jsonb("missing_skills").$type<string[]>().default([]).notNull(),
  coverLetter: text("cover_letter"),
  status: text("status").default("queued").notNull(), // queued | applying | applied | needs_review | failed | skipped
  statusReason: text("status_reason"),
  workerLog: text("worker_log"),
  appliedAt: timestamp("applied_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
