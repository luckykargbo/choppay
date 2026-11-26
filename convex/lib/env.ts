/**
 * Safe Convex environment variable accessor.
 * Treats empty strings or `CHANGE_ME_...` template slots as unconfigured so
 * pre-created dashboard slots NEVER activate broken live API calls or weak
 * webhook secrets until real credentials are entered in Convex Dashboard.
 */
export function getConfiguredEnv(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  if (/^(CHANGE_ME|REPLACE_WITH|YOUR_|PLACEHOLDER)/i.test(trimmed)) {
    return undefined;
  }
  return trimmed;
}

export function isEnvSlotPresent(value: string | undefined): boolean {
  return Boolean(value && value.trim().length > 0);
}
