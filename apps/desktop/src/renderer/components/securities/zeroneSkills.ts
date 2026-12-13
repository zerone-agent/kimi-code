import { z } from 'zod';

const api = 'https://skills-api.zerone.run/api';
const site = 'https://skills.zerone.run';
const entry = z.object({
  name: z.string().regex(/^[a-z0-9][a-z0-9_-]*$/i),
  description: z.string().nullish().transform((value) => value ?? ''),
  category: z.string(),
  frameworks: z.array(z.string()).nullish(),
  updated_at: z.string().optional(),
});
const catalog = z.object({ data: z.array(entry) });

export type ZeroneSkill = z.infer<typeof entry>;
export type ZeroneLanguage = 'zh' | 'en';

export function zeroneSite(language: ZeroneLanguage, name?: string): string {
  return `${site}/${language}${name ? `/skill/${encodeURIComponent(name)}` : ''}`;
}

async function read(path: string, language: ZeroneLanguage, signal: AbortSignal): Promise<Response> {
  const url = new URL(`${api}/${path}`);
  url.searchParams.set('lang', language);
  if (path === 'skills') url.searchParams.set('framework', 'insightflow');
  const response = await fetch(url.href, {
    credentials: 'omit',
    signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}

export async function listZeroneSkills(language: ZeroneLanguage, signal: AbortSignal): Promise<ZeroneSkill[]> {
  const response = await read('skills', language, signal);
  return catalog.parse(await response.json()).data.filter((skill) => skill.frameworks?.includes('insightflow'));
}

export async function readZeroneSkill(name: string, language: ZeroneLanguage, signal: AbortSignal): Promise<string> {
  const response = await read(`skills/${encodeURIComponent(name)}/readme`, language, signal);
  const markdown = await response.text();
  return markdown.replace(
    /\]\((?:\.\.\/)+(claudecode|claude|codex|cursor|insightflow|kiro|opencode|openclaw|qoder|zerone)\/[a-z0-9_-]+\/INSTALL(?:-(zh|en))?\.md\)/gi,
    (_link, folder: string, locale: string | undefined) => {
      const framework = folder.toLowerCase() === 'claudecode' ? 'claude' : folder.toLowerCase();
      return `](${api}/skills/${encodeURIComponent(name)}/install?framework=${framework}&lang=${locale?.toLowerCase() ?? language})`;
    },
  );
}
