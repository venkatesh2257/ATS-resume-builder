/**
 * Free & Open-Source LLM Client
 * Priority order:
 * 1. Groq (free tier, ultra-fast Llama 3.3 70B)
 * 2. Google Gemini (free tier)
 * 3. OpenRouter (free models)
 * 4. Local Ollama (100% local open-source)
 * 5. Returns null -> callers fall back to deterministic NLP/TF-IDF logic
 */

export async function generateCompletion(prompt: string, systemPrompt?: string): Promise<string | null> {
  const messages = [
    ...(systemPrompt ? [{ role: "system", content: systemPrompt }] : []),
    { role: "user", content: prompt },
  ];

  // 1. Groq
  if (process.env.GROQ_API_KEY) {
    try {
      const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.GROQ_API_KEY}`,
        },
        body: JSON.stringify({
          model: "llama-3.3-70b-versatile",
          messages,
          temperature: 0.3,
          max_tokens: 1200,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.choices?.[0]?.message?.content ?? null;
      }
    } catch {
      // fall through
    }
  }

  // 2. Google Gemini
  if (process.env.GEMINI_API_KEY) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${process.env.GEMINI_API_KEY}`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [
            {
              parts: [{ text: systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt }],
            },
          ],
          generationConfig: { temperature: 0.3, maxOutputTokens: 1200 },
        }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.candidates?.[0]?.content?.parts?.[0]?.text ?? null;
      }
    } catch {
      // fall through
    }
  }

  // 3. OpenRouter
  if (process.env.OPENROUTER_API_KEY) {
    try {
      const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${process.env.OPENROUTER_API_KEY}`,
        },
        body: JSON.stringify({
          model: "meta-llama/llama-3.3-70b-instruct:free",
          messages,
          temperature: 0.3,
          max_tokens: 1200,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.choices?.[0]?.message?.content ?? null;
      }
    } catch {
      // fall through
    }
  }

  // 4. Local Ollama
  if (process.env.OLLAMA_BASE_URL) {
    try {
      const res = await fetch(`${process.env.OLLAMA_BASE_URL}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: process.env.OLLAMA_MODEL || "llama3.2",
          messages,
          stream: false,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        return data.message?.content ?? null;
      }
    } catch {
      // fall through
    }
  }

  return null;
}
