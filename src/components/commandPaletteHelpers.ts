export type CommandScope = 'all' | 'actions' | 'tasks' | 'syllabus' | 'revisions';

export interface CommandScopeMeta {
  id: CommandScope;
  label: string;
  prefixHint?: string;
}

export const COMMAND_SCOPES: readonly CommandScopeMeta[] = [
  { id: 'all', label: 'All' },
  { id: 'actions', label: 'Actions', prefixHint: '>' },
  { id: 'tasks', label: 'Tasks', prefixHint: '#' },
  { id: 'syllabus', label: 'Syllabus', prefixHint: '/' },
  { id: 'revisions', label: 'Revisions', prefixHint: 'r' },
] as const;

export const RECENT_COMMANDS_STORAGE_KEY = 'command_palette_recent_v1';
export const MAX_RECENT_COMMANDS = 5;

export interface ParsedCommandQuery {
  raw: string;
  prefixScope: CommandScope | null;
  prefixSymbol: string | null;
  searchText: string;
  isQuickAddExplicit: boolean;
  quickAddTitle: string;
  prefersTomorrow: boolean;
}

/**
 * Parses command palette input for optional prefix shortcuts and natural quick-add date cues.
 * Supported prefixes (must be followed by whitespace, except `>` and `/` which also allow tight forms):
 *  - `>` -> Actions & Navigation scope
 *  - `#` -> Today Tasks scope
 *  - `/` -> Syllabus Topics scope
 *  - `r ` -> Spaced Revisions scope
 *  - `+ ` or `t ` -> Explicit quick-add task mode
 *
 * Also detects trailing or leading `tomorrow` (e.g. "Revise Polity tomorrow" or "tomorrow: Mock test")
 * so quick-add can promote Tomorrow above Today automatically.
 */
export function parseCommandQuery(rawQuery: string): ParsedCommandQuery {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return {
      raw: '',
      prefixScope: null,
      prefixSymbol: null,
      searchText: '',
      isQuickAddExplicit: false,
      quickAddTitle: '',
      prefersTomorrow: false,
    };
  }

  let prefixScope: CommandScope | null = null;
  let prefixSymbol: string | null = null;
  let isQuickAddExplicit = false;
  let body = trimmed;

  if (trimmed.startsWith('>')) {
    prefixScope = 'actions';
    prefixSymbol = '>';
    body = trimmed.slice(1).trim();
  } else if (trimmed.startsWith('#')) {
    prefixScope = 'tasks';
    prefixSymbol = '#';
    body = trimmed.slice(1).trim();
  } else if (trimmed.startsWith('/')) {
    prefixScope = 'syllabus';
    prefixSymbol = '/';
    body = trimmed.slice(1).trim();
  } else if (/^r\s+/i.test(trimmed)) {
    prefixScope = 'revisions';
    prefixSymbol = 'r';
    body = trimmed.replace(/^r\s+/i, '').trim();
  } else if (/^(\+|t)\s+/i.test(trimmed)) {
    isQuickAddExplicit = true;
    prefixSymbol = trimmed[0].toLowerCase();
    body = trimmed.replace(/^(\+|t)\s+/i, '').trim();
  } else if (/^(add|new|task)\s+/i.test(trimmed)) {
    isQuickAddExplicit = true;
    body = trimmed.replace(/^(add|new|task)\s+/i, '').trim();
  }

  // Detect natural "tomorrow" cue for quick-add only when not explicitly scoped to non-task views
  let quickAddTitle = body;
  let prefersTomorrow = false;

  if (!prefixScope || prefixScope === 'tasks') {
    const trailingMatch = quickAddTitle.match(/\s+(?:for\s+|on\s+)?tomorrow$/i);
    const leadingMatch = quickAddTitle.match(/^(?:for\s+|on\s+)?tomorrow[:\s-]+/i);

    if (trailingMatch) {
      const stripped = quickAddTitle.slice(0, quickAddTitle.length - trailingMatch[0].length).trim();
      if (stripped.length >= 2) {
        quickAddTitle = stripped;
        prefersTomorrow = true;
      }
    } else if (leadingMatch) {
      const stripped = quickAddTitle.slice(leadingMatch[0].length).trim();
      if (stripped.length >= 2) {
        quickAddTitle = stripped;
        prefersTomorrow = true;
      }
    }
  }

  return {
    raw: trimmed,
    prefixScope,
    prefixSymbol,
    searchText: body,
    isQuickAddExplicit,
    quickAddTitle: prefixScope && prefixScope !== 'tasks' ? '' : quickAddTitle,
    prefersTomorrow,
  };
}

/**
 * Checks whether every whitespace-separated term in query exists inside haystack (case-insensitive).
 */
export function filterMatchesAllTerms(haystack: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const lower = haystack.toLowerCase();
  return q.split(/\s+/).every((part) => lower.includes(part));
}

export interface KeyValueStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function getSafeStorage(storage?: KeyValueStorageLike | null): KeyValueStorageLike | null {
  if (storage !== undefined) return storage;
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Loads recently executed command IDs from localStorage (SSR-safe, deduplicated, capped at MAX_RECENT_COMMANDS).
 */
export function loadRecentCommandIds(storage?: KeyValueStorageLike | null): string[] {
  const store = getSafeStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(RECENT_COMMANDS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const result: string[] = [];
    for (const item of parsed) {
      if (typeof item === 'string' && item.trim() && !seen.has(item)) {
        seen.add(item);
        result.push(item);
        if (result.length >= MAX_RECENT_COMMANDS) break;
      }
    }
    return result;
  } catch {
    return [];
  }
}

/**
 * Prepends a command ID into the recent commands list in localStorage.
 * Transient dynamic IDs like quick-add-* are ignored to keep the Recent section actionable.
 */
export function saveRecentCommandId(
  id: string,
  storage?: KeyValueStorageLike | null
): string[] {
  const trimmed = id.trim();
  if (!trimmed || trimmed.startsWith('quick-add-')) {
    return loadRecentCommandIds(storage);
  }
  const existing = loadRecentCommandIds(storage);
  const next = [trimmed, ...existing.filter((entry) => entry !== trimmed)].slice(
    0,
    MAX_RECENT_COMMANDS
  );
  const store = getSafeStorage(storage);
  if (store) {
    try {
      store.setItem(RECENT_COMMANDS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  return next;
}
