import type { CategoryItem } from '../src/types';

export const DEFAULT_USER_CATEGORIES: CategoryItem[] = [
  {
    id: 'cat_personal_learning',
    name: 'Personal Learning',
    icon: '📖',
    color: '#7c3aed',
    isDefault: true,
  },
];

/**
 * Normalizes a category name for case-insensitive, whitespace-tolerant comparisons.
 */
export function normalizeCategoryName(name: unknown): string {
  if (typeof name !== 'string') return '';
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * Builds a deterministic fallback ID when a legacy/corrupt category record is missing `id`.
 */
export function buildDeterministicCategoryId(name: string): string {
  const norm = normalizeCategoryName(name);
  if (norm === 'personal learning') return 'cat_personal_learning';
  const slug = norm.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'custom';
  return `cat_${slug}`;
}

/**
 * Deduplicates categories safely while preserving user metadata (`icon`, `color`, `isDefault`)
 * and maintaining deterministic ordering.
 *
 * Rules:
 * 1. Ignores null/non-object entries or entries with empty names.
 * 2. Trims & collapses internal whitespace on `name`.
 * 3. Deduplicates by exact stable `id` AND by normalized case-insensitive `name`.
 * 4. When duplicates collide, preserves the canonical entry (preferring `isDefault: true`,
 *    then the first encountered entry) and backfills missing `icon`/`color` from later duplicates
 *    so user metadata is never silently lost.
 */
export function deduplicateCategories(
  categories: Array<Partial<CategoryItem> | null | undefined>
): CategoryItem[] {
  if (!Array.isArray(categories) || categories.length === 0) {
    return [];
  }

  const byName = new Map<string, CategoryItem>();
  const idToName = new Map<string, string>();
  const order: string[] = [];

  for (const raw of categories) {
    if (!raw || typeof raw !== 'object') continue;
    const rawName = typeof raw.name === 'string' ? raw.name.trim().replace(/\s+/g, ' ') : '';
    if (!rawName) continue;

    const normName = normalizeCategoryName(rawName);
    const rawId =
      typeof raw.id === 'string' && raw.id.trim().length > 0
        ? raw.id.trim()
        : buildDeterministicCategoryId(rawName);

    const candidate: CategoryItem = {
      id: rawId,
      name: rawName,
      icon: typeof raw.icon === 'string' && raw.icon.trim() ? raw.icon.trim() : '🏷️',
      color: typeof raw.color === 'string' && raw.color.trim() ? raw.color.trim() : '#6366f1',
      isDefault: Boolean(raw.isDefault),
    };

    // Check collision by normalized name OR by existing ID
    const existingNameKey = byName.has(normName) ? normName : idToName.get(rawId);
    if (!existingNameKey) {
      byName.set(normName, candidate);
      idToName.set(candidate.id, normName);
      order.push(normName);
      continue;
    }

    const existing = byName.get(existingNameKey)!;
    // Prefer canonical default entry if duplicate is marked default and existing is not
    const preferCandidate = Boolean(candidate.isDefault) && !existing.isDefault;
    const primary = preferCandidate ? candidate : existing;
    const secondary = preferCandidate ? existing : candidate;

    const merged: CategoryItem = {
      id: primary.id || secondary.id,
      name: primary.name || secondary.name,
      icon: primary.icon && primary.icon !== '🏷️' ? primary.icon : secondary.icon || '🏷️',
      color: primary.color && primary.color !== '#6366f1' ? primary.color : secondary.color || '#6366f1',
      isDefault: Boolean(primary.isDefault || secondary.isDefault),
    };

    byName.set(existingNameKey, merged);
    idToName.set(merged.id, existingNameKey);
    idToName.set(rawId, existingNameKey);
  }

  return order.map((key) => byName.get(key)!).filter(Boolean);
}

/**
 * Finds a category by normalized name (case-insensitive, trimmed).
 */
export function findCategoryByName(
  categories: CategoryItem[],
  name: string
): CategoryItem | undefined {
  const norm = normalizeCategoryName(name);
  if (!norm) return undefined;
  return categories.find((c) => normalizeCategoryName(c.name) === norm);
}
