import os
import json
import httpx
from parser import generate_id

async def call_gemini(prompt: str, system_instruction: str = None, api_key: str = None) -> str:
    key = api_key or os.getenv("GEMINI_API_KEY")
    if not key:
        raise ValueError("GEMINI_API_KEY is not configured")
        
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "temperature": 0.2
        }
    }
    if system_instruction:
        payload["systemInstruction"] = {
            "parts": [{"text": system_instruction}]
        }
        
    url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-1.5-flash:generateContent?key={key}"
    async with httpx.AsyncClient(timeout=60.0) as client:
        response = await client.post(url, json=payload, headers={"Content-Type": "application/json"})
        if response.status_code != 200:
            raise Exception(f"Gemini API returned status code {response.status_code}: {response.text}")
        data = response.json()
        try:
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            return text
        except (KeyError, IndexError):
            raise Exception("Invalid response structure from Gemini API")

async def call_openai(prompt: str, system_instruction: str = None, api_key: str = None, model: str = "gpt-5") -> str:
    key = api_key or os.getenv("OPENAI_API_KEY")
    if not key or key == "your_api_key_here":
        raise ValueError("OPENAI_API_KEY is not configured")
        
    headers = {
        "Authorization": f"Bearer {key}",
        "Content-Type": "application/json"
    }
    messages = []
    if system_instruction:
        messages.append({"role": "system", "content": system_instruction})
    messages.append({"role": "user", "content": prompt})
    
    payload = {
        "model": model,
        "messages": messages,
        "response_format": {"type": "json_object"},
        "temperature": 0.3
    }
    
    url = "https://api.openai.com/v1/chat/completions"
    async with httpx.AsyncClient(timeout=60.0) as client:
        response = await client.post(url, json=payload, headers=headers)
        if response.status_code != 200:
            raise Exception(f"OpenAI API returned status code {response.status_code}: {response.text}")
        data = response.json()
        try:
            return data["choices"][0]["message"]["content"]
        except (KeyError, IndexError):
            raise Exception("Invalid response structure from OpenAI API")

async def ai_call(prompt: str, system_instruction: str = None, api_key_override: str = None, provider_override: str = None) -> str:
    """Intelligently route the request to Gemini or OpenAI, checking overrides first."""
    # Determine provider
    provider = provider_override
    if not provider:
        if api_key_override:
            # Infer from key pattern
            provider = "openai" if api_key_override.startswith("sk-") else "gemini"
        else:
            provider = "gemini" if os.getenv("GEMINI_API_KEY") else "openai"
            
    if provider == "gemini":
        return await call_gemini(prompt, system_instruction, api_key_override)
    else:
        return await call_openai(prompt, system_instruction, api_key_override)

async def parse_resume_with_ai(text: str, api_key: str = None, provider: str = None) -> dict:
    """Parse resume text into a structured JSON using AI."""
    system_instruction = """You are an expert resume parser. Parse the raw resume text and extract all details into a structured JSON matching this schema:
{
  "personalInfo": {
    "fullName": "string (required, extract name or use a placeholder if not found)",
    "email": "string (required, extract valid email address or use a placeholder if not found)",
    "phone": "string (required, extract phone number or use a placeholder)",
    "location": "string (optional)",
    "linkedin": "string (optional)",
    "website": "string (optional)",
    "github": "string (optional)",
    "living": "string (optional, current living city)",
    "native": "string (optional, native place/country)"
  },
  "summary": "string (optional, professional summary)",
  "experience": [
    {
      "company": "string (required)",
      "position": "string (required)",
      "location": "string (optional)",
      "startDate": "string (required)",
      "endDate": "string (optional)",
      "current": boolean (default false),
      "responsibilities": ["string"]
    }
  ],
  "education": [
    {
      "institution": "string (required)",
      "degree": "string (required)",
      "field": "string (required)",
      "location": "string (optional)",
      "graduationDate": "string (optional)",
      "gpa": "string (optional)"
    }
  ],
  "skills": [
    {
      "category": "string (required, category of skills)",
      "skills": ["string"]
    }
  ]
}

Ensure all required fields are filled. If not found, use empty strings. Do not generate 'id' fields; these will be handled programmatically."""

    raw_response = await ai_call(f"Parse this resume text:\n\n{text}", system_instruction, api_key, provider)
    parsed = json.loads(raw_response)
    
    return {
        "personalInfo": {
            "fullName": parsed.get("personalInfo", {}).get("fullName") or "Resume Uploaded - Please Enter Name",
            "email": parsed.get("personalInfo", {}).get("email") or "resume@example.com",
            "phone": parsed.get("personalInfo", {}).get("phone") or "Please enter your phone",
            "location": parsed.get("personalInfo", {}).get("location") or "",
            "linkedin": parsed.get("personalInfo", {}).get("linkedin") or "",
            "website": parsed.get("personalInfo", {}).get("website") or "",
            "github": parsed.get("personalInfo", {}).get("github") or "",
            "living": parsed.get("personalInfo", {}).get("living") or "",
            "native": parsed.get("personalInfo", {}).get("native") or "",
        },
        "summary": parsed.get("summary") or "Please enter your professional summary",
        "experience": [{
            "id": generate_id(),
            "company": exp.get("company") or "Company",
            "position": exp.get("position") or "Position",
            "location": exp.get("location") or "",
            "startDate": exp.get("startDate") or "Date",
            "endDate": exp.get("endDate") or "",
            "current": bool(exp.get("current")),
            "responsibilities": exp.get("responsibilities") if isinstance(exp.get("responsibilities"), list) else []
        } for exp in parsed.get("experience", [])],
        "education": [{
            "id": generate_id(),
            "institution": edu.get("institution") or "Institution",
            "degree": edu.get("degree") or "Degree",
            "field": edu.get("field") or "Field of study",
            "graduationDate": edu.get("graduationDate") or "",
            "gpa": edu.get("gpa") or ""
        } for edu in parsed.get("education", [])],
        "skills": [{
            "id": generate_id(),
            "category": skill.get("category") or "Technical Skills",
            "skills": skill.get("skills") if isinstance(skill.get("skills"), list) else []
        } for skill in parsed.get("skills", [])]
    }

async def extract_keywords(job_description: str, api_key: str = None, provider: str = None) -> list:
    """Extract ATS keywords from job description using AI."""
    system_instruction = """You are an ATS (Applicant Tracking System) expert. Extract key keywords from job descriptions and categorize them. Return JSON in this exact format: { "keywords": [{ "keyword": "string", "category": "skill" | "experience" | "education" | "certification" | "general", "importance": "high" | "medium" | "low" }] }"""
    
    raw_response = await ai_call(f"Extract keywords from this job description:\n\n{job_description}", system_instruction, api_key, provider)
    data = json.loads(raw_response)
    return data.get("keywords") or []

async def optimize_resume(job_description: str, current_resume: dict, api_key: str = None, provider: str = None) -> dict:
    """Optimize resume content for a job description using AI."""
    system_instruction = """You are a professional resume writer specializing in ATS optimization. Your goal is to create resumes with 92%+ ATS compatibility. Focus on:
1. Incorporating relevant keywords from the job description naturally
2. Using action verbs and quantifiable achievements
3. Maintaining ATS-friendly formatting (no tables, columns, or complex layouts)
4. Optimizing section order and content for the specific role
5. Ensuring all critical skills and requirements are addressed

Return JSON with the complete optimized resume matching this structure: {
  "personalInfo": { "fullName": "", "email": "", "phone": "", "location": "", "linkedin": "", "website": "", "github": "", "living": "", "native": "" },
  "summary": "",
  "experience": [{ "id": "", "company": "", "position": "", "location": "", "startDate": "", "endDate": "", "current": false, "responsibilities": [] }],
  "education": [{ "id": "", "institution": "", "degree": "", "field": "", "location": "", "graduationDate": "", "gpa": "" }],
  "skills": [{ "id": "", "category": "", "skills": [] }]
}

IMPORTANT: Preserve existing personal information, company names, dates, and education details. Only enhance wording and add missing keywords."""

    prompt = f"Job Description:\n{job_description}\n\nCurrent Resume:\n{json.dumps(current_resume, indent=2)}\n\nOptimize this resume for the job description while maintaining all personal information."
    
    raw_response = await ai_call(prompt, system_instruction, api_key, provider)
    optimized = json.loads(raw_response)
    
    # Re-inject IDs if missing in generation
    for exp in optimized.get("experience", []):
        if not exp.get("id"): exp["id"] = generate_id()
    for edu in optimized.get("education", []):
        if not edu.get("id"): edu["id"] = generate_id()
    for s in optimized.get("skills", []):
        if not s.get("id"): s["id"] = generate_id()
        
    return optimized

async def get_ai_suggestions(resume: dict, keywords: list, api_key: str = None, provider: str = None) -> list:
    """Get actionable suggestions for improving the resume's ATS score."""
    try:
        resume_text = json.dumps(resume).lower()
        missing = []
        for kw in keywords:
            word = (kw.get("keyword") or "").strip().lower()
            if word and word not in resume_text:
                missing.append(kw.get("keyword"))
                
        system_instruction = """You are an ATS expert providing actionable suggestions. Based on the keyword analysis, provide 3-5 specific suggestions to improve the resume's ATS score. Return JSON: { "suggestions": ["string"] }"""
        prompt = f"Resume missing keywords: {', '.join(missing[:10])}. Provide improvement suggestions."
        
        raw_response = await ai_call(prompt, system_instruction, api_key, provider)
        data = json.loads(raw_response)
        return data.get("suggestions") or []
    except Exception as e:
        print(f"Error getting suggestions: {e}")
        return [
            "Add more relevant keywords from the job description",
            "Include quantifiable achievements in your experience",
            "Ensure all sections are complete with detailed information"
        ]
