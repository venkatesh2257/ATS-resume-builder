# AutoApply Open

100% free, open-source autonomous job search & auto-apply platform built with **Next.js 15**, **NextAuth v5** (Google, GitHub, LinkedIn), **Drizzle ORM + PostgreSQL**, **real-time job board APIs**, and a **Playwright autonomous apply worker** for Render & Vercel.

## Features
- **Public OAuth Sign-In:** Continue with **Google**, **GitHub**, **LinkedIn**, or quick email sign-in.
- **Resume Upload & Parsing:** Upload PDF, DOCX, or TXT resumes; extracts contact info, target roles, skills, and experience.
- **100% Real Job Platforms:** Searches live openings from **Greenhouse**, **Lever**, **Ashby**, **Remotive**, **Arbeitnow**, and **Himalayas** — zero mock listings.
- **Free & Open-Source AI:** Supports **Groq** (free tier), **Google Gemini** (free tier), **OpenRouter** (free models), **Ollama** (local), plus a built-in deterministic ATS scorer that works with zero API keys.
- **Autonomous Auto-Apply Worker:** Dockerized FastAPI + Playwright service (`worker/`) that fills ATS forms, attaches your resume, generates tailored cover notes, respects CAPTCHA/human-verification gates (pausing in `needs_review` instead of bypassing), and enforces daily caps.

## Local Development
```bash
cp .env.example .env
npm install
npm run db:push   # optional if DATABASE_URL is set; falls back to in-memory demo without DB
npm run dev
```
Open `http://localhost:3000`.

## Deploying for Free (Vercel + Render + Neon/Supabase)
1. **Database:** Create a free PostgreSQL database on [Neon](https://neon.tech), [Supabase](https://supabase.com), or Render Postgres, and set `DATABASE_URL`. Run `npm run db:push`.
2. **Frontend & API (Vercel):** Import this repo on [Vercel](https://vercel.com), add `DATABASE_URL`, `AUTH_SECRET`, and your OAuth keys (`AUTH_GOOGLE_ID`/`SECRET`, `AUTH_GITHUB_ID`/`SECRET`, `AUTH_LINKEDIN_ID`/`SECRET`).
3. **Playwright Worker (Render):** Deploy `./worker/Dockerfile` as a Web Service on [Render](https://render.com) (or use the included `render.yaml` Blueprint), then set `WORKER_URL` and `WORKER_SECRET` in Vercel.

## License
MIT
