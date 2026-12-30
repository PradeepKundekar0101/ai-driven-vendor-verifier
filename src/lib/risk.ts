import { matchState } from "./matching";
import { CHECK_LABELS, ofKind, type Check, type Decision, type Finding, type NewsEvent, type Risk } from "./types";

const SERIOUS = new Set(["fraud", "corruption", "legal action", "insolvency", "data breach"]);
export const isSerious = (news: NewsEvent) =>
  SERIOUS.has(news.category) || news.stage === "charged" || news.stage === "convicted";

export function monthsAgo(now: Date, months: number): string {
  const d = new Date(now);
  d.setUTCMonth(d.getUTCMonth() - months);
  return d.toISOString().slice(0, 10);
}

const joined = (items: string[]) => new Intl.ListFormat("en").format(items);

/** The highest rule that applies sets the level. AI has no part in this. */
export function assessRisk(findings: Finding[], checks: Check[], decisions: Decision[], now: Date): Risk {
  const risk = (level: Risk["level"], rule: string, label = level[0].toUpperCase() + level.slice(1)): Risk => ({ level, label, rule });
  const matches = ofKind(findings, "sanction").map((f) => ({ ...f.data, state: matchState(f, decisions) }));
  const confirmed = matches.filter((m) => m.state === "confirmed");

  if (confirmed.some((m) => m.subjectType === "company")) return risk("critical", "The vendor has a confirmed sanctions match.");
  if (confirmed.some((m) => m.subjectType === "owner" && (m.ownerPercent ?? 0) >= 50))
    return risk("critical", "A confirmed sanctioned owner holds 50% or more.");

  if (matches.some((m) => m.state === "possible")) return risk("high", "A possible sanctions match is not reviewed yet.");
  if (confirmed.some((m) => m.subjectType === "director")) return risk("high", "A director is sanctioned.");
  if (confirmed.some((m) => m.subjectType === "owner"))
    return risk("high", "A sanctioned owner holds less than 50%, or the source does not give the share.");

  const company = ofKind(findings, "company")[0]?.data;
  if (company?.status === "dissolved") return risk("high", "The company is dissolved.");
  if (company?.status === "insolvent") return risk("high", "The company is insolvent.");

  if (ofKind(findings, "news").some((f) => isSerious(f.data) && f.data.date >= monthsAgo(now, 24)))
    return risk("medium", "Serious negative news was published in the last 24 months.");
  if (ofKind(findings, "not_found").length) return risk("medium", "No registry record was found.");
  if (company?.incorporatedOn && company.incorporatedOn > monthsAgo(now, 12))
    return risk("medium", "The company was registered less than 12 months ago.");

  const failed = checks.filter((c) => !["done", "not_available"].includes(c.status) || c.unjudged);
  if (failed.length)
    return risk("incomplete", `Not finished: ${joined(failed.map((c) => CHECK_LABELS[c.name].toLowerCase()))}. No higher rule applies.`);

  const missing = checks.filter((c) => c.status === "not_available").map((c) => CHECK_LABELS[c.name].toLowerCase());
  for (const c of checks) if (c.status === "done" && c.partial) missing.push(`part of the ${CHECK_LABELS[c.name].toLowerCase()}`);
  if (company?.status === "unknown") missing.push(`whether the company is active (the registry says "${company.statusText}")`);
  return missing.length
    ? risk("low", `All checks finished and no risk rule applies. Not available from the source: ${joined(missing)}.`, "Low, limited data")
    : risk("low", "All checks finished and no risk rule applies.");
}

const ORDER = ["low", "incomplete", "medium", "high", "critical"];
export const riskWentUp = (before: string, after: string) => ORDER.indexOf(after) > ORDER.indexOf(before);
