import { extractText } from "unpdf";
import mammoth from "mammoth";
import type { ParsedResumeProfile } from "@/db/schema";
import { generateCompletion } from "./ai";

const COMMON_SKILLS = [
  "javascript", "typescript", "python", "java", "go", "golang", "rust", "c++", "c#", "ruby", "php",
  "react", "next.js", "nextjs", "vue", "angular", "svelte", "node.js", "nodejs", "express", "nestjs",
  "fastapi", "django", "flask", "spring boot", "graphql", "rest", "tailwind", "html", "css",
  "postgresql", "postgres", "mysql", "mongodb", "redis", "elasticsearch", "sqlite", "prisma", "drizzle",
  "aws", "gcp", "azure", "docker", "kubernetes", "terraform", "ci/cd", "github actions", "linux",
  "git", "playwright", "selenium", "cypress", "jest", "pytest", "machine learning", "deep learning",
  "pytorch", "tensorflow", "langchain", "llm", "rag", "openai", "nlp", "data science", "pandas", "sql",
  "spark", "airflow", "kafka", "microservices", "figma", "product management", "agile", "scrum",
];

const ROLE_PATTERNS = [
  "Software Engineer",
  "Full Stack Developer",
  "Full-Stack Engineer",
  "Frontend Engineer",
  "Backend Engineer",
  "AI Engineer",
  "Machine Learning Engineer",
  "Data Scientist",
  "Data Engineer",
  "DevOps Engineer",
  "Site Reliability Engineer",
  "Cloud Engineer",
  "Mobile Developer",
  "React Developer",
  "Python Developer",
  "Node.js Developer",
  "Product Manager",
  "QA Engineer",
  "Automation Engineer",
];

export async function extractResumeText(buffer: Buffer, fileName: string): Promise<string> {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const uint8 = new Uint8Array(buffer);
    const result = await extractText(uint8, { mergePages: true });
    return (result.text || "").trim();
  }
  if (lower.endsWith(".docx")) {
    const result = await mammoth.extractRawText({ buffer });
    return (result.value || "").trim();
  }
  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    return buffer.toString("utf-8").trim();
  }
  throw new Error("Unsupported file type. Please upload a PDF, DOCX, TXT, or MD resume.");
}

function deterministicParse(rawText: string, fallbackName = "", fallbackEmail = ""): ParsedResumeProfile {
  const emailMatch = rawText.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const phoneMatch = rawText.match(/(\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}/);
  const linkedinMatch = rawText.match(/https?:\/\/(www\.)?linkedin\.com\/in\/[a-zA-Z0-9_-]+\/?/i);
  const githubMatch = rawText.match(/https?:\/\/(www\.)?github\.com\/[a-zA-Z0-9_-]+\/?/i);

  const lower = rawText.toLowerCase();
  const skills = COMMON_SKILLS.filter((skill) => {
    const escaped = skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, "i").test(lower);
  });

  const targetRoles = ROLE_PATTERNS.filter((role) => lower.includes(role.toLowerCase()));
  if (targetRoles.length === 0) {
    if (skills.includes("react") && (skills.includes("node.js") || skills.includes("python"))) {
      targetRoles.push("Full Stack Engineer", "Software Engineer");
    } else if (skills.includes("react") || skills.includes("next.js")) {
      targetRoles.push("Frontend Engineer", "Software Engineer");
    } else if (skills.includes("python") && (skills.includes("machine learning") || skills.includes("llm"))) {
      targetRoles.push("AI Engineer", "Backend Engineer");
    } else {
      targetRoles.push("Software Engineer");
    }
  }

  const yearsMatch = rawText.match(/(\d+)\+?\s+years?\s+(of\s+)?experience/i);
  const yearsExperience = yearsMatch ? Math.min(30, parseInt(yearsMatch[1], 10)) : 2;

  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const firstLine = lines[0] && lines[0].length < 60 && !lines[0].includes("@") ? lines[0] : fallbackName;

  return {
    fullName: firstLine || fallbackName || "Candidate",
    email: emailMatch?.[0] || fallbackEmail || "",
    phone: phoneMatch?.[0] || "",
    location: "Remote / Open to Relocation",
    linkedinUrl: linkedinMatch?.[0] || "",
    githubUrl: githubMatch?.[0] || "",
    portfolioUrl: "",
    headline: targetRoles[0] || "Software Engineer",
    targetRoles: targetRoles.slice(0, 5),
    skills: Array.from(new Set(skills)).slice(0, 30),
    yearsExperience,
    summary: lines.slice(0, 6).join(" ").slice(0, 400),
  };
}

export async function parseResumeProfile(
  rawText: string,
  fallbackName = "",
  fallbackEmail = ""
): Promise<ParsedResumeProfile> {
  const base = deterministicParse(rawText, fallbackName, fallbackEmail);

  const aiResponse = await generateCompletion(
    `Extract structured candidate profile JSON from this resume text. Return ONLY valid JSON with keys:
fullName (string), email (string), phone (string), location (string), linkedinUrl (string), githubUrl (string), portfolioUrl (string), headline (string), targetRoles (string[] of 3-5 job titles), skills (string[] of up to 25 technical/domain skills), yearsExperience (number), summary (2-sentence string).

Resume text:
${rawText.slice(0, 6000)}`,
    "You are an expert ATS resume parser. Output strictly valid JSON with no markdown fences."
  );

  if (aiResponse) {
    try {
      const cleaned = aiResponse.replace(/```json|```/g, "").trim();
      const parsed = JSON.parse(cleaned) as Partial<ParsedResumeProfile>;
      return {
        fullName: parsed.fullName || base.fullName,
        email: parsed.email || base.email,
        phone: parsed.phone || base.phone,
        location: parsed.location || base.location,
        linkedinUrl: parsed.linkedinUrl || base.linkedinUrl,
        githubUrl: parsed.githubUrl || base.githubUrl,
        portfolioUrl: parsed.portfolioUrl || base.portfolioUrl,
        headline: parsed.headline || base.headline,
        targetRoles: Array.isArray(parsed.targetRoles) && parsed.targetRoles.length > 0 ? parsed.targetRoles : base.targetRoles,
        skills: Array.isArray(parsed.skills) && parsed.skills.length > 0 ? parsed.skills : base.skills,
        yearsExperience: typeof parsed.yearsExperience === "number" ? parsed.yearsExperience : base.yearsExperience,
        summary: parsed.summary || base.summary,
      };
    } catch {
      return base;
    }
  }

  return base;
}

export function scoreJobAgainstProfile(
  jobTitle: string,
  jobDescription: string,
  jobTags: string[],
  profile: ParsedResumeProfile
): { score: number; matchedSkills: string[]; missingSkills: string[] } {
  const text = `${jobTitle} ${jobTags.join(" ")} ${jobDescription}`.toLowerCase();
  const titleLower = jobTitle.toLowerCase();

  const matchedSkills: string[] = [];
  for (const skill of profile.skills) {
    const s = skill.toLowerCase();
    if (text.includes(s)) {
      matchedSkills.push(skill);
    }
  }

  const jobRelevantSkills = COMMON_SKILLS.filter((s) => text.includes(s));
  const missingSkills = jobRelevantSkills
    .filter((s) => !profile.skills.map((ps) => ps.toLowerCase()).includes(s))
    .slice(0, 8);

  const roleMatch = profile.targetRoles.some((role) => {
    const words = role.toLowerCase().split(/\s+/).filter((w) => w.length > 2);
    return words.filter((w) => titleLower.includes(w)).length >= Math.min(2, words.length);
  });

  const skillRatio =
    jobRelevantSkills.length > 0
      ? matchedSkills.length / Math.max(4, jobRelevantSkills.length)
      : matchedSkills.length / Math.max(1, Math.min(8, profile.skills.length));

  let score = Math.round(Math.min(1, skillRatio) * 65 + (roleMatch ? 30 : 10));
  if (matchedSkills.length >= 5) score = Math.max(score, 72);
  score = Math.max(15, Math.min(99, score));

  return { score, matchedSkills: matchedSkills.slice(0, 12), missingSkills };
}

export async function generateTailoredCoverNote(
  jobTitle: string,
  company: string,
  jobDescription: string,
  profile: ParsedResumeProfile
): Promise<string> {
  const aiNote = await generateCompletion(
    `Write a concise, genuine 120-word cover note for ${profile.fullName} applying to "${jobTitle}" at "${company}".
Candidate headline: ${profile.headline}
Candidate skills: ${profile.skills.slice(0, 12).join(", ")}
Candidate summary: ${profile.summary}
Job description snippet: ${jobDescription.slice(0, 1500)}
Do not invent any experience not listed above.`,
    "You write concise, authentic job application cover notes."
  );

  if (aiNote) return aiNote.trim();

  return `Hi ${company} Hiring Team,\n\nI am excited to apply for the ${jobTitle} role at ${company}. With ${profile.yearsExperience}+ years of experience as a ${profile.headline} and strong hands-on expertise in ${profile.skills.slice(0, 6).join(", ")}, I would love to contribute to your team.\n\nBest regards,\n${profile.fullName}`;
}
