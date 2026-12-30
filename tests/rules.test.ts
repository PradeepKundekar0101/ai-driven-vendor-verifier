import { describe, expect, it } from "vitest";
import { diffFindings } from "@/lib/diff";
import { classifyMatch, matchState } from "@/lib/matching";
import { noMatchText, statusText } from "@/lib/report-html";
import { assessRisk } from "@/lib/risk";
import { CHECKS, type Check, type Decision, type Finding, type SanctionsMatch } from "@/lib/types";

const now = new Date("2026-12-30T00:00:00Z");
const base = { ref: "F1", title: "", source: "Test", sourceUrl: "https://example.com", fetchedAt: now.toISOString() };
const checks = (over: Partial<Record<string, Check["status"]>> = {}): Check[] =>
  CHECKS.map((name) => ({ name, status: over[name] ?? "done", source: "Test", sourceUrl: null, fetchedAt: null }));
const company = (over = {}): Finding => ({
  ...base, check: "registry", kind: "company", key: "company",
  data: { name: "Acme", status: "active", statusText: "Active", registrationNumber: "1", address: "1 Road", incorporatedOn: "2010-01-01", previousNames: [], ...over },
});
const sanction = (over: Partial<SanctionsMatch> = {}, key = "sanction:acme:Q1") => ({
  ...base, check: "sanctions" as const, kind: "sanction" as const, key,
  data: { subject: "Acme", subjectType: "company", ownerPercent: null, entityName: "ACME", lists: ["OFAC"], score: 0.8, reason: "", result: "possible", sourceHash: "h1", ...over } as SanctionsMatch,
});
const director: Finding = { ...base, check: "directors", kind: "director", key: "director:a", data: { name: "A", role: "Director", appointedOn: null } };
const owner: Finding = { ...base, check: "ownership", kind: "owner", key: "owner:b", data: { name: "B", percentMin: 75, percentText: "75%" } };
const news = (over = {}): Finding => ({
  ...base, check: "news", kind: "news", key: "news:1",
  data: { date: "2026-06-01", publisher: "Daily", category: "fraud", stage: "accused", line: "Accused of fraud", urls: ["https://a.example/1"], headlines: ["Acme accused"], ...over },
});
const decide = (decision: Decision["decision"], sourceHash = "h1", createdAt = "2026-12-01"): Decision =>
  ({ matchKey: "sanction:acme:Q1", sourceHash, decision, note: "n", userEmail: "a@b.c", createdAt });
const level = (f: Finding[], c = checks(), d: Decision[] = []) => assessRisk(f, c, d, now).level;

describe("a check that did not cover everything", () => {
  it("says which people were screened for sanctions", () => {
    expect(noMatchText(checks(), [director, owner])).toBe("No match was found for the company, its listed directors, and its listed owners.");
    expect(noMatchText(checks(), [director])).toBe("No match was found for the company and its listed directors. The registry lists no owner to check.");
    expect(noMatchText(checks({ directors: "not_available", ownership: "failed" }), [])).toBe("No match was found for the company. The directors and owners were not checked, because the registry source did not give them.");
  });
  it("is never plain low, and names what is missing", () => {
    const partial = checks().map((c) => (c.name === "news" ? { ...c, partial: "Sent 10 of 1,255." } : c));
    expect(assessRisk([company()], partial, [], now)).toMatchObject({ level: "low", label: "Low, limited data", rule: expect.stringContaining("part of the negative news") });
    expect(partial.map(statusText)).toContain("Partly done");
    const unjudged = partial.map((c) => (c.name === "news" ? { ...c, unjudged: 7 } : c));
    expect(level([company()], unjudged)).toBe("incomplete");
  });
});

describe("matching", () => {
  const listed = { score: 0.99, countries: ["gb"], registrationNumbers: ["00012345"], leis: [] };
  it("confirms only on the same ID in the same country", () => {
    expect(classifyMatch({ country: "GB", registrationNumber: "12345", lei: null }, listed)).toBe("confirmed");
    expect(classifyMatch({ country: "DE", registrationNumber: "12345", lei: null }, listed)).toBe("possible");
    expect(classifyMatch({ country: "GB", registrationNumber: "999", lei: null }, listed)).toBe("possible");
  });
  it("never confirms on a name, or on two missing IDs", () => {
    expect(classifyMatch(null, { ...listed, score: 1 })).toBe("possible");
    expect(classifyMatch({ country: "GB", registrationNumber: "", lei: null }, { ...listed, registrationNumbers: [""] })).toBe("possible");
  });
  it("uses 0.70 as the limit", () => {
    expect(classifyMatch(null, { ...listed, score: 0.7 })).toBe("possible");
    expect(classifyMatch(null, { ...listed, score: 0.699 })).toBe("hidden");
  });
  it("keeps a dismissal until the source record changes, and uses the newest decision", () => {
    expect(matchState(sanction(), [decide("dismissed")])).toBe("dismissed");
    expect(matchState(sanction({ sourceHash: "h2" }), [decide("dismissed")])).toBe("possible");
    expect(matchState(sanction(), [decide("dismissed"), decide("confirmed", "h1", "2026-12-02")])).toBe("confirmed");
  });
});

describe("risk", () => {
  it("critical", () => {
    expect(level([sanction({ result: "confirmed" })])).toBe("critical");
    expect(level([sanction()], checks(), [decide("confirmed")])).toBe("critical");
    expect(level([sanction({ result: "confirmed", subjectType: "owner", ownerPercent: 50 })])).toBe("critical");
  });
  it("high", () => {
    expect(level([sanction()])).toBe("high");
    expect(level([sanction({ result: "confirmed", subjectType: "director" })])).toBe("high");
    expect(level([sanction({ result: "confirmed", subjectType: "owner", ownerPercent: 25 })])).toBe("high");
    expect(level([company({ status: "dissolved" })])).toBe("high");
    expect(level([company({ status: "insolvent" })])).toBe("high");
  });
  it("medium", () => {
    expect(level([company(), news()])).toBe("medium");
    expect(level([company({ incorporatedOn: "2026-06-01" })])).toBe("medium");
    expect(level([{ ...base, check: "registry", kind: "not_found", key: "not_found", data: { searchedName: "x" } }])).toBe("medium");
    expect(level([company(), news({ date: "2024-01-01" })])).toBe("low");
    expect(level([company(), news({ category: "environment", stage: "reported" })])).toBe("low");
  });
  it("is never low when a check is missing, and higher rules still win", () => {
    expect(level([company()], checks({ sanctions: "failed" }))).toBe("incomplete");
    expect(level([company()], checks({ news: "waiting" }))).toBe("incomplete");
    expect(level([company({ status: "dissolved" })], checks({ sanctions: "failed" }))).toBe("high");
  });
  it("low, and low with limited data", () => {
    expect(assessRisk([company()], checks(), [], now).label).toBe("Low");
    const limited = assessRisk([company()], checks({ directors: "not_available", ownership: "not_available" }), [], now);
    expect(limited.label).toBe("Low, limited data");
    expect(limited.rule).toContain("directors and ownership");
    expect(level([sanction()], checks(), [decide("dismissed")])).toBe("low");
  });
});

describe("changes", () => {
  const run = (findings: Finding[], c = checks()) => ({ findings, checks: c });
  const director = (name: string): Finding => ({ ...base, check: "directors", kind: "director", key: `director:${name}`, data: { name, role: "Director", appointedOn: null } });

  it("reports nothing when nothing changed", () => {
    const f = [company(), director("A"), sanction(), news()];
    expect(diffFindings(run(f), run(f), [])).toEqual([]);
    expect(diffFindings(run([company({ statusText: "active" })]), run([company({ statusText: "Active" })]), [])).toEqual([]);
  });
  it("sets the PRD alert levels", () => {
    const out = diffFindings(run([company()]), run([company({ status: "insolvent", statusText: "Insolvency", address: "2 Road" }), director("B"), sanction(), news()]), []);
    expect(out.map((c) => [c.kind, c.level])).toEqual([
      ["status", "high"], ["address", "low"], ["director", "low"], ["sanction", "critical"], ["news", "medium"],
    ]);
    expect(out[0]).toMatchObject({ before: "Active", after: "Insolvency" });
  });
  it("does not report removals when a source is down", () => {
    expect(diffFindings(run([company(), director("A"), sanction()]), run([], checks({ registry: "failed", directors: "failed", sanctions: "failed" })), [])).toEqual([]);
  });
  it("still finds a new match after a month when the source was down", () => {
    const down = checks({ sanctions: "failed", registry: "failed" }).map((c) => (c.status === "failed" ? { ...c, staleFrom: "2026-10-01" } : c));
    const out = diffFindings(run([company()], down), run([company({ address: "New" }), sanction()]), []);
    expect(out.map((c) => c.kind)).toEqual(["address", "sanction"]);
    expect(diffFindings(run([], checks({ sanctions: "failed" })), run([sanction()]), [])).toHaveLength(1);
  });
  it("counts one story on several sites once", () => {
    const again = news({ urls: ["https://b.example/9", "https://a.example/1"], headlines: ["Other words"] });
    expect(diffFindings(run([news()]), run([again]), [])).toEqual([]);
    expect(diffFindings(run([news()]), run([news({ urls: ["https://c.example"], headlines: ["ACME accused!"] })]), [])).toEqual([]);
  });
  it("stays quiet for a dismissed match until the record changes", () => {
    expect(diffFindings(run([]), run([sanction()]), [decide("dismissed")])).toEqual([]);
    expect(diffFindings(run([sanction()]), run([sanction({ sourceHash: "h2" })]), [decide("dismissed")])[0].level).toBe("critical");
  });
});
