export type VaultDocument = { type: string; tags: string[] | null };

export function isRequirementReady(requirement: string, documents: VaultDocument[]) {
  const normalized = requirement.trim().toLowerCase();
  return documents.some(document => {
    const labels = [document.type, ...(document.tags ?? [])].map(value => value.toLowerCase());
    return labels.some(label => label === normalized || label.includes(normalized) || normalized.includes(label));
  });
}
