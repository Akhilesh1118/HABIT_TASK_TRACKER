export const FOCUS_SESSION_PRESET_TAGS = [
  'Deep Work',
  'Revision',
  'Practice',
  'Mock Test',
  'Reading',
  'Problem Solving',
] as const;

export const MAX_FOCUS_TAGS = 8;
export const MAX_FOCUS_TAG_LENGTH = 32;
export const MAX_FOCUS_NOTES_LENGTH = 1000;

/**
 * Sanitizes, trims, deduplicates (case-insensitively), and caps focus session tags.
 */
export function sanitizeFocusTags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const cleaned = item.trim().replace(/\s+/g, ' ').slice(0, MAX_FOCUS_TAG_LENGTH);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= MAX_FOCUS_TAGS) break;
  }
  return result;
}

/**
 * Sanitizes optional session notes while preserving meaningful line breaks.
 */
export function sanitizeFocusNotes(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, MAX_FOCUS_NOTES_LENGTH);
  return trimmed ? trimmed : undefined;
}
