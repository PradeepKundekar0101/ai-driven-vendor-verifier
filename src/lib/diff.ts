import { matchState } from "./matching";
import { isSerious } from "./risk";
import { ofKind, type Change, type Check, type Company, type Decision, type Finding, type NewsEvent } from "./types";

const headlineKey = (h: string) => h.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Registries change capitals now and then. That is not news for anyone. */
const differs = (a: string | null, b: string | null) => a?.toLowerCase() !== b?.toLowerCase();
/** The same event can be reported by other sites next month, so any shared link or headline counts. */
export const sameEvent = (a: NewsEvent, b: NewsEvent) =>
  a.urls.some((u) => b.urls.includes(u)) ||
  a.headlines.some((h) => b.headlines.some((other) => headlineKey(other) === headlineKey(h)));

/**
 * Compares two reports. An outage never looks like a finding that was removed:
 * a failed check is skipped now, and the next run compares with the older findings
 * the failed report carried (staleFrom). Sanctions and news that no earlier run could
 * check count as new, so a first-time match is never missed.
 */
export function diffFindings(
  prev: { findings: Finding[]; checks: Check[] },
  next: { findings: Finding[]; checks: Check[] },
  decisions: Decision[],
): Change[] {
  const finished = (name: string) => next.checks.some((c) => c.name === name && c.status === "done");
  const comparable = (name: string) =>
    finished(name) && prev.checks.some((c) => c.name === name && (c.status === "done" || c.staleFrom));
  const changes: Change[] = [];

  if (comparable("registry")) {
    const before = ofKind(prev.findings, "company")[0]?.data;
    const found = ofKind(next.findings, "company")[0];
    if (before && found) {
      const after = found.data;
      const add = (kind: string, title: string, a: string | null, b: string | null, level: Change["level"] = "low") =>
        differs(a, b) && changes.push({ kind, level, title, before: a, after: b, sourceUrl: found.sourceUrl });
      const bad = (c: Company) => c.status === "dissolved" || c.status === "insolvent";
      if (after.status !== before.status || differs(after.statusText, before.statusText))
        add("status", bad(after) && after.status !== before.status ? `Company is now ${after.status}` : "Company status changed",
          before.statusText, after.statusText, bad(after) && after.status !== before.status ? "high" : "low");
      add("name", "Company name changed", before.name, after.name);
      add("address", "Registered address changed", before.address, after.address);
    }
  }

  for (const [check, kind, noun] of [["directors", "director", "Director"], ["ownership", "owner", "Owner"]] as const) {
    if (!comparable(check)) continue;
    const text = (f: Finding) =>
      f.kind === "owner" ? [f.data.name, f.data.percentText].filter(Boolean).join(", ")
      : f.kind === "director" ? `${f.data.name}, ${f.data.role}` : f.title;
    const before = new Map(ofKind(prev.findings, kind).map((f) => [f.key, f as Finding]));
    const after = new Map(ofKind(next.findings, kind).map((f) => [f.key, f as Finding]));
    for (const [key, f] of after) {
      const old = before.get(key);
      if (!old) changes.push({ kind, level: "low", title: `${noun} added`, before: null, after: text(f), sourceUrl: f.sourceUrl });
      else if (differs(text(old), text(f)))
        changes.push({ kind, level: "low", title: `${noun} changed`, before: text(old), after: text(f), sourceUrl: f.sourceUrl });
    }
    for (const [key, f] of before)
      if (!after.has(key)) changes.push({ kind, level: "low", title: `${noun} removed`, before: text(f), after: null, sourceUrl: f.sourceUrl });
  }

  if (finished("sanctions")) {
    const old = new Map(ofKind(prev.findings, "sanction").map((f) => [f.key, f]));
    for (const f of ofKind(next.findings, "sanction")) {
      const state = matchState(f, decisions);
      const seen = old.get(f.key);
      if (state === "dismissed" || (seen && seen.data.sourceHash === f.data.sourceHash)) continue;
      changes.push({
        kind: "sanction", level: "critical",
        title: `${seen ? "Sanctions record changed" : `New ${state} sanctions match`}: ${f.data.subject}`,
        before: seen ? describe(seen.data) : null, after: describe(f.data), sourceUrl: f.sourceUrl,
      });
    }
    const current = new Set(ofKind(next.findings, "sanction").map((f) => f.key));
    for (const [key, f] of old)
      if (!current.has(key) && matchState(f, decisions) !== "dismissed")
        changes.push({ kind: "sanction", level: "low", title: `No longer listed: ${f.data.subject}`, before: describe(f.data), after: null, sourceUrl: f.sourceUrl });
  }

  if (finished("news")) {
    const old = ofKind(prev.findings, "news");
    for (const f of ofKind(next.findings, "news"))
      if (isSerious(f.data) && !old.some((o) => sameEvent(o.data, f.data)))
        changes.push({ kind: "news", level: "medium", title: `New negative news: ${f.data.category}`, before: null, after: f.data.line, sourceUrl: f.sourceUrl });
  }
  return changes;
}

const describe = (m: { entityName: string; lists: string[]; score: number }) =>
  `${m.entityName} (${m.lists.join(", ")}), score ${m.score.toFixed(2)}`;
