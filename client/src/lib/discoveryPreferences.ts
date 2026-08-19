export function updateExclusionList<T>(current: readonly T[] | null | undefined, value: T, remove = false): T[] {
  const values = current ?? [];
  return remove ? values.filter(item => item !== value) : Array.from(new Set([...values, value]));
}

export function normalizeExclusionKeyword(value: string): string | null {
  const normalized = value.trim().replace(/\s+/g, " ").slice(0, 120);
  return normalized || null;
}
