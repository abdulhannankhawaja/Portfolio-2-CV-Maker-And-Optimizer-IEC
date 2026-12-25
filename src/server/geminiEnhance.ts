/**
 * Optional Server-Side Gemini Prose Enhancement (Hybrid Mode).
 * Uses @google/genai Interactions API (ai.interactions.create) with:
 * - model: 'gemini-helium' (free-tier friendly fast text model)
 * - store: false (zero server retention of candidate data)
 * - strict XML delimiters around untrusted data
 * - User-Agent: 'aistudio-build'
 *
 * IMPORTANT: Any output returned here STILL passes through the independent
 * deterministic FactChecker before reaching the user — zero fabrication guaranteed!
 */
import { GoogleGenAI } from '@google/genai';
import { APP_CONFIG } from '../core/config';
import { PROMPT_REGISTRY } from '../core/prompts';
import type { CandidateProfile, JobProfile } from '../core/schemas';

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim().length < 10) return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length >= 10);
}

export async function enhanceSummaryWithGemini(
  profile: CandidateProfile,
  jobProfile: JobProfile
): Promise<{ summary?: string; error?: string; latencyMs: number }> {
  const ai = getClient();
  const start = performance.now();
  if (!ai) {
    return {
      error: 'GEMINI_API_KEY is not configured in Settings > Secrets. Used offline deterministic writer instead.',
      latencyMs: 0,
    };
  }

  try {
    const prompt = [
      'Write a crisp, factual 2-sentence professional CV summary targeting the role below.',
      'Use ONLY skills, employers, titles, and facts from <VERIFIED_FACTS>. Never add new metrics, tools, or claims.',
      `<TARGET_ROLE>${jobProfile.title} (${jobProfile.domain})</TARGET_ROLE>`,
      `<MUST_HAVE_SKILLS>${jobProfile.mustHaveSkills.join(', ')}</MUST_HAVE_SKILLS>`,
      `<VERIFIED_FACTS>${JSON.stringify({
        headline: profile.headline,
        skills: profile.skills.slice(0, 20),
        roles: profile.experiences.slice(0, 3).map((e) => ({ title: e.title, employer: e.employer })),
      })}</VERIFIED_FACTS>`,
    ].join('\n');

    const interaction = await Promise.race([
      ai.interactions.create({
        model: APP_CONFIG.geminiModelDefault,
        input: prompt,
        system_instruction: PROMPT_REGISTRY.cvWriter.systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini request timed out.')), APP_CONFIG.geminiTimeoutMs)
      ),
    ]);

    const summary = interaction.output_text?.trim();
    return {
      summary: summary || undefined,
      latencyMs: Math.round(performance.now() - start),
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Gemini call failed.',
      latencyMs: Math.round(performance.now() - start),
    };
  }
}

export async function enhanceCoverLetterWithGemini(
  profile: CandidateProfile,
  jobProfile: JobProfile
): Promise<{ body?: string; error?: string; latencyMs: number }> {
  const ai = getClient();
  const start = performance.now();
  if (!ai) {
    return {
      error: 'GEMINI_API_KEY is not configured in Settings > Secrets.',
      latencyMs: 0,
    };
  }

  try {
    const prompt = [
      'Write strictly the 3 body paragraphs of a concise professional cover letter (no subject line, no salutation, no sign-off). Separate paragraphs with blank lines.',
      'Use ONLY verified facts inside <VERIFIED_FACTS>. Never invent skills, numbers, or degrees.',
      `<TARGET_ROLE>${jobProfile.title} at ${jobProfile.company || 'the company'}</TARGET_ROLE>`,
      `<VERIFIED_FACTS>${JSON.stringify({
        skills: profile.skills.slice(0, 18),
        recentRole: profile.experiences[0]
          ? {
              title: profile.experiences[0].title,
              employer: profile.experiences[0].employer,
              dates: `${profile.experiences[0].startDate} - ${profile.experiences[0].endDate}`,
              highlights: profile.experiences[0].bullets.slice(0, 2).map((b) => b.text),
            }
          : null,
      })}</VERIFIED_FACTS>`,
    ].join('\n');

    const interaction = await Promise.race([
      ai.interactions.create({
        model: APP_CONFIG.geminiModelDefault,
        input: prompt,
        system_instruction: PROMPT_REGISTRY.coverLetter.systemInstruction,
        generation_config: { thinking_level: 'low' },
        store: false,
      }),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Gemini request timed out.')), APP_CONFIG.geminiTimeoutMs)
      ),
    ]);

    return {
      body: interaction.output_text?.trim() || undefined,
      latencyMs: Math.round(performance.now() - start),
    };
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Gemini call failed.',
      latencyMs: Math.round(performance.now() - start),
    };
  }
}
