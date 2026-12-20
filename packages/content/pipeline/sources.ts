import tiers from './sources.json'

export type SourceTier = 1 | 2 | 3
export interface SourceTiers {
  tier1: readonly string[]
  tier2: readonly string[]
  tier3: readonly string[]
}

export const defaultTiers: SourceTiers = tiers

const matches = (host: string, pattern: string) =>
  pattern.startsWith('.')
    ? host.endsWith(pattern)
    : host === pattern || host.endsWith(`.${pattern}`)

/** Tier of a URL by host. `listed` is false for a host in no tier list: counted as Tier 3 and flagged. */
export function classifySource(
  url: string,
  list: SourceTiers = defaultTiers,
): { tier: SourceTier; host: string; listed: boolean } {
  const host = new URL(url).hostname.toLowerCase()
  if (list.tier1.some((p) => matches(host, p))) return { tier: 1, host, listed: true }
  if (list.tier2.some((p) => matches(host, p))) return { tier: 2, host, listed: true }
  return { tier: 3, host, listed: list.tier3.some((p) => matches(host, p)) }
}
