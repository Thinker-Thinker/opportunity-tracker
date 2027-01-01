export type VaultDocument = { type: string; tags: string[] | null };

/** True when the vault holds a document whose type or a tag matches the requirement. */
export function isRequirementReady(requirement: string, documents: VaultDocument[]) {
  const normalized = requirement.trim().toLowerCase();
  if (!normalized) return true;
  return documents.some(document => {
    const labels = [document.type === "other" ? "" : document.type, ...(document.tags ?? [])].map(value => value.toLowerCase()).filter(Boolean);
    return labels.some(label => label === normalized || label.includes(normalized) || normalized.includes(label));
  });
}

/** JSON list columns come back parsed from MySQL and TiDB but as text from MariaDB; this accepts both. */
export function asStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  if (typeof value === "string" && value.trim().startsWith("[")) {
    try {
      return asStringArray(JSON.parse(value));
    } catch {
      return [];
    }
  }
  return [];
}
