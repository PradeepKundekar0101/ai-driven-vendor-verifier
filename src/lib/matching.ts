import type { Decision, FindingOf, SanctionsMatch } from "./types";

export const POSSIBLE_MATCH_SCORE = 0.7;

export const normalizeId = (id: string) => id.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+/, "");
export const slug = (text: string) =>
  text.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "");

type Ids = { country: string; registrationNumber: string | null; lei: string | null };
type Listed = { score: number; countries: string[]; registrationNumbers: string[]; leis: string[] };

/** A name alone never confirms: only the same registration number or LEI, in the same country, does. */
export function classifyMatch(vendor: Ids | null, listed: Listed): "confirmed" | "possible" | "hidden" {
  if (vendor && listed.countries.some((c) => c.toUpperCase() === vendor.country)) {
    const same = (id: string | null, ids: string[]) =>
      id !== null && normalizeId(id) !== "" && ids.some((other) => normalizeId(other) === normalizeId(id));
    if (same(vendor.registrationNumber, listed.registrationNumbers) || same(vendor.lei, listed.leis)) return "confirmed";
  }
  return listed.score >= POSSIBLE_MATCH_SCORE ? "possible" : "hidden";
}

export type MatchState = "confirmed" | "possible" | "dismissed";

/** A person's decision wins, until the source record changes. */
export function matchState(finding: FindingOf<"sanction", SanctionsMatch>, decisions: Decision[]): MatchState {
  return decisionFor(finding, decisions)?.decision ?? finding.data.result;
}

export function decisionFor(finding: FindingOf<"sanction", SanctionsMatch>, decisions: Decision[]) {
  return decisions
    .filter((d) => d.matchKey === finding.key && d.sourceHash === finding.data.sourceHash)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
}
