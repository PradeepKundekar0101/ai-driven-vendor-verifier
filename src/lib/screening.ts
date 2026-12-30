import type pg from "pg";
import { writeSummary, type Complete } from "./ai";
import { audit, reportFiles, rows, transaction, type Queryable } from "./db";
import { diffFindings, sameEvent } from "./diff";
import { formatDateTime } from "./format";
import { matchState, normalizeId, slug } from "./matching";
import { SourceError } from "./providers/http";
import { liveSources } from "./providers/live";
import { sampleSources } from "./providers/sample";
import type { Sources, Subject } from "./providers/types";
import { queue, REBUILD, SCREEN } from "./queue";
import { renderPdfs } from "./pdf";
import { reportHtml } from "./report-html";
import { assessRisk, riskWentUp } from "./risk";
import { CHECK_LABELS, CHECKS, ofKind, type Change, type Check, type CheckName, type Company, type Decision, type Finding, type Owner, type Snapshot } from "./types";

export type VendorRow = {
  id: string; org_id: string; name: string; country: string; region: string | null; registration_number: string | null; lei: string | null;
  registry_source: string | null; registry_ref: string | null; is_sample: boolean;
};
type Overrides = { sources?: Sources; complete?: Complete | null };

/** Adds a screening and its job in one step. A second click finds the open one and adds nothing. */
export async function startScreening(vendorId: string, trigger: "new" | "refresh" | "scheduled", costUsd = 0): Promise<{ id: string; started: boolean }> {
  const boss = await queue();
  return transaction(async (tx) => {
    const [created] = await rows<{ id: string }>(
      `insert into screenings (org_id, vendor_id, trigger, cost_usd) select org_id, id, $2, $3 from vendors where id = $1
       on conflict (vendor_id) where status in ('queued', 'running') do nothing returning id`, [vendorId, trigger, costUsd], tx);
    if (!created) {
      const [open] = await rows<{ id: string }>("select id from screenings where vendor_id = $1 order by created_at desc limit 1", [vendorId], tx);
      return { id: open.id, started: false };
    }
    await tx.query("insert into check_results (org_id, vendor_id, screening_id, check_name) select org_id, vendor_id, id, unnest($2::text[]) from screenings where id = $1", [created.id, CHECKS]);
    await boss.send(SCREEN, { screeningId: created.id }, { db: { executeSql: (text, values) => tx.query(text, values as unknown[]) } });
    return { id: created.id, started: true };
  });
}

type ReportRow = { version: number; snapshot: Snapshot; risk_level: string; risk_label: string; created_at: string; screening_id: string };
const latestReport = async (vendorId: string, on?: Queryable) =>
  (await rows<ReportRow>("select version, snapshot, risk_level, risk_label, created_at, screening_id from reports where vendor_id = $1 order by version desc limit 1", [vendorId], on))[0] ?? null;

export const loadDecisions = (vendorId: string, on?: Queryable) =>
  rows<Decision>(`select match_key as "matchKey", source_hash as "sourceHash", decision, note, user_email as "userEmail", created_at as "createdAt" from match_decisions where vendor_id = $1 order by created_at`, [vendorId], on);

type Without<K extends string> = Finding extends infer F ? (F extends Finding ? Omit<F, K> : never) : never;
type Draft = Without<"ref">;

export async function runScreening(screeningId: string, { sources, complete }: Overrides = {}): Promise<void> {
  const [screening] = await rows<{ vendor_id: string; status: string; trigger: string }>(
    "update screenings set status = 'running', started_at = coalesce(started_at, now()) where id = $1 and status in ('queued', 'running') returning vendor_id, status, trigger", [screeningId]);
  if (!screening) return; // A repeated job for a finished screening does nothing.
  const [vendor] = await rows<VendorRow>("select * from vendors where id = $1", [screening.vendor_id]);
  const previous = await latestReport(vendor.id);
  const from = sources ?? (vendor.is_sample
    ? sampleSources(vendor.registry_ref!, previous !== null)
    : liveSources({ registrySource: vendor.registry_source, registryRef: vendor.registry_ref, country: vendor.country }));

  const checks = new Map<CheckName, Check>();
  const drafts: Draft[] = [];
  const save = async (name: CheckName, status: Check["status"], extra: Partial<Check> & { raw?: unknown; costUsd?: number } = {}) => {
    const finished = status !== "running";
    const check: Check = { name, status, source: extra.source ?? null, sourceUrl: extra.sourceUrl ?? null, error: extra.error ?? null, partial: extra.partial ?? null, note: extra.note ?? null, unjudged: extra.unjudged ?? 0, fetchedAt: finished ? new Date().toISOString() : null };
    if (status === "failed") {
      const old = previous?.snapshot.checks.find((c) => c.name === name);
      // Keep the last good result, with its own date.
      check.staleFrom = old ? (old.status === "failed" ? old.staleFrom ?? null : old.fetchedAt) : null;
      if (check.staleFrom) drafts.push(...previous!.snapshot.findings.filter((f) => f.check === name).map(({ ref: _, ...f }) => f as Draft));
    }
    checks.set(name, check);
    await rows("update check_results set status = $3, source = $4, source_url = $5, error = $6, raw = $7, fetched_at = $8, cost_usd = $9 where screening_id = $1 and check_name = $2",
      [screeningId, name, status, check.source, check.sourceUrl, check.error, extra.raw === undefined ? null : JSON.stringify(extra.raw), check.fetchedAt, extra.costUsd ?? 0]);
  };
  /** A source that is down fails its own checks. A bug in our code still stops the job, so it is seen. */
  const guard = async (names: CheckName[], run: () => Promise<void>) => {
    try {
      await Promise.all(names.map((n) => save(n, "running")));
      await run();
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      for (const name of names) await save(name, "failed", { error: error.message });
    }
  };
  const found = (draft: Without<"ref" | "fetchedAt">) => drafts.push({ ...draft, fetchedAt: new Date().toISOString() });
  const known = (): Company | undefined => drafts.flatMap((d) => (d.kind === "company" ? [d.data] : []))[0];

  const registryThenSanctions = async () => {
    await guard(["registry", "directors", "ownership"], async () => {
      const record = await from.registry();
      if (!record) {
        found({ check: "registry", kind: "not_found", key: "not_found", title: "Not found in the registry", source: "Registry search", sourceUrl: "", data: { searchedName: vendor.name } });
        await save("registry", "done", { source: "Registry search" });
        await save("directors", "not_available");
        await save("ownership", "not_available");
        return;
      }
      const { company, source, sourceUrl } = record;
      const origin = { source, sourceUrl };
      found({ check: "registry", kind: "company", key: "company", title: company.name, ...origin, data: company });

      const directorKeys = new Set<string>();
      if (record.directors.status === "done")
        for (const d of record.directors.items) {
          const key = `director:${slug(d.name)}:${slug(d.role)}`;
          if (!directorKeys.has(key)) found({ check: "directors", kind: "director", key, title: d.name, ...origin, data: d });
          directorKeys.add(key);
        }
      const owners = new Map<string, Owner>();
      if (record.owners.status === "done") for (const o of record.owners.items) if (!owners.has(slug(o.name))) owners.set(slug(o.name), o);
      for (const [key, o] of owners) found({ check: "ownership", kind: "owner", key: `owner:${key}`, title: o.name, ...origin, data: o });

      let groupProblem: string | null = null;
      try {
        const group = await from.group({ ...company, lei: company.lei ?? vendor.lei });
        for (const r of group?.relatives ?? [])
          found({ check: "ownership", kind: "relative", key: `relative:${r.relation}:${r.lei}`, title: r.name, source: vendor.is_sample ? "Sample registry" : "GLEIF", sourceUrl: group!.sourceUrl, data: r });
      } catch (error) {
        if (!(error instanceof SourceError)) throw error;
        groupProblem = `Group companies are missing: ${error.message}`;
      }
      const errorOf = (s: typeof record.directors | typeof record.owners) => (s.status === "failed" ? s.error : null);
      await save("registry", "done", { ...origin, raw: record.raw, costUsd: record.costUsd });
      await save("directors", record.directors.status, { ...origin, error: errorOf(record.directors) });
      await save("ownership", record.owners.status, { ...origin, error: errorOf(record.owners) ?? groupProblem, note: record.owners.status === "done" ? record.owners.note : null });
    });

    await guard(["sanctions"], async () => {
      const company = known();
      const everyone = subjectsOf(company?.name ?? vendor.name, drafts);
      const skipped = Math.max(0, everyone.length - MAX_SANCTIONS_NAMES);
      const result = await from.sanctions(
        { name: company?.name ?? vendor.name, country: vendor.country, registrationNumber: company?.registrationNumber ?? vendor.registration_number, lei: company?.lei ?? vendor.lei },
        everyone.slice(0, MAX_SANCTIONS_NAMES));
      const origin = { source: result.source, sourceUrl: result.sourceUrl };
      for (const { id, sourceUrl, ...data } of result.matches)
        found({ check: "sanctions", kind: "sanction", key: `sanction:${id}`, title: `${data.subject}: ${data.entityName}`, source: result.source, sourceUrl, data });
      if (result.hidden.length) await audit(vendor.org_id, null, "sanctions.hidden_matches", vendor.name, { screeningId, matches: result.hidden });
      await save("sanctions", "done", { ...origin, unjudged: skipped, partial: skipped ? `${MAX_SANCTIONS_NAMES} of ${everyone.length} names were checked: the company, then its owners, then its directors in registry order.` : null, raw: result.raw, costUsd: result.costUsd });
    });
  };

  const news = () => guard(["news"], async () => {
    const old = ofKind(previous?.snapshot.findings ?? [], "news");
    const result = await from.news({ name: vendor.name, country: vendor.country, registrationNumber: vendor.registration_number, lei: vendor.lei }, old);
    const keys = new Set<string>();
    for (const event of result.events) {
      const key = old.find((o) => sameEvent(o.data, event))?.key ?? `news:${slug(event.urls.toSorted()[0])}`;
      if (keys.has(key)) continue;
      keys.add(key);
      found({ check: "news", kind: "news", key, title: event.line, source: event.publisher, sourceUrl: event.urls[0], data: event });
    }
    await save("news", "done", { partial: result.partial, unjudged: result.unjudged, source: result.source, sourceUrl: result.sourceUrl, raw: result.raw, costUsd: result.costUsd });
  });

  // A failed job must not leave the other half still writing to the same rows.
  const outcomes = await Promise.allSettled([registryThenSanctions(), news()]);
  const crash = outcomes.find((o) => o.status === "rejected");
  if (crash) throw crash.reason;

  const findings = CHECKS.flatMap((name) => drafts.filter((d) => d.check === name)).map((d, i) => ({ ...d, ref: `F${i + 1}` }) as Finding);
  await buildReport(vendor, screeningId, complete, async () => ({ findings, checks: CHECKS.map((n) => checks.get(n)!), compare: true }));
}

/** Every name is billed, about $0.08. A large partnership has hundreds of members. */
const MAX_SANCTIONS_NAMES = 50;
/** Everyone the sanctions check covers, once each. An owner counts before a director, because the share matters for risk. */
function subjectsOf(companyName: string, drafts: Draft[]): Subject[] {
  const subjects = new Map<string, Subject>([[slug(companyName), { name: companyName, type: "company", ownerPercent: null }]]);
  const add = (s: Subject) => { if (!subjects.has(slug(s.name))) subjects.set(slug(s.name), s); };
  for (const d of drafts) if (d.kind === "owner") add({ name: d.data.name, type: "owner", ownerPercent: d.data.percentMin });
  for (const d of drafts) if (d.kind === "director") add({ name: d.data.name, type: "director", ownerPercent: null });
  return [...subjects.values()];
}

export function compareReports(previous: { snapshot: Snapshot; risk_level: string; risk_label: string }, next: { findings: Finding[]; checks: Check[] }, risk: { level: string; label: string }, decisions: Decision[]): Change[] {
  const changes = diffFindings(previous.snapshot, next, decisions);
  for (const check of next.checks)
    if (check.status === "failed" && previous.snapshot.checks.find((c) => c.name === check.name)?.status !== "failed")
      changes.push({ kind: "check_failed", level: "medium", title: `Refresh could not finish: ${CHECK_LABELS[check.name].toLowerCase()}`, before: null, after: check.error ?? null, sourceUrl: null });
  // One change gives one alert, so a higher risk is only news when no alert above explains it.
  if (riskWentUp(previous.risk_level, risk.level) && risk.level !== "incomplete" && !changes.some((c) => c.level === "critical" || c.level === "high"))
    changes.push({ kind: "risk", level: "high", title: "Risk level went up", before: previous.risk_label, after: risk.label, sourceUrl: null });
  return changes;
}

type Content = { findings: Finding[]; checks: Check[]; compare: boolean };

/** Writes one new report version. The lock keeps two jobs for one vendor from taking the same number. */
async function buildReport(vendor: VendorRow, screeningId: string, complete: Complete | null | undefined, load: (previous: ReportRow | null, decisions: Decision[]) => Promise<Content | null>) {
  await transaction(async (tx: pg.PoolClient) => {
    await tx.query("select pg_advisory_xact_lock(hashtext($1))", [vendor.id]);
    const previous = await latestReport(vendor.id, tx);
    const decisions = await loadDecisions(vendor.id, tx);
    const content = await load(previous, decisions);
    if (!content) return;
    const { findings, checks, compare } = content;

    const now = new Date();
    const risk = assessRisk(findings, checks, decisions, now);
    const changes = compare && previous ? compareReports(previous, { findings, checks }, risk, decisions) : null;
    const summary = await writeSummary(vendor.name, findings, checks, decisions, risk, complete);
    const company = ofKind(findings, "company")[0]?.data;
    const registrationNumber = company?.registrationNumber ?? vendor.registration_number;
    const snapshot: Snapshot = { vendor: { name: vendor.name, country: vendor.country, registrationNumber, isSample: vendor.is_sample }, checks, findings, decisions, changes };

    const [{ id, org }] = await rows<{ id: string; org: string }>("select gen_random_uuid() as id, name as org from organizations where id = $1", [vendor.org_id], tx);
    const version = (previous?.version ?? 0) + 1;
    const html = reportHtml({ id, version, createdAt: now.toISOString(), organization: org, risk, summary: summary.sentences, snapshot });
    const path = `${vendor.org_id}/${vendor.id}/${id}`;
    for (const [size, pdf] of Object.entries(await renderPdfs(html, `${vendor.name.replace(/\.$/, "")}. Report ${id}, version ${version}, created ${formatDateTime(now.toISOString())}`))) {
      const { error } = await reportFiles().upload(`${path}-${size}.pdf`, pdf, { contentType: "application/pdf" });
      if (error) throw new Error(`Saving the PDF failed: ${error.message}`);
    }

    await tx.query(`insert into reports (id, org_id, vendor_id, screening_id, version, risk_level, risk_label, rule, summary, snapshot, model, prompt_version, file_path, created_at)
      values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [id, vendor.org_id, vendor.id, screeningId, version, risk.level, risk.label, risk.rule, JSON.stringify(summary.sentences), JSON.stringify(snapshot), summary.model, summary.promptVersion, path, now]);
    for (const c of changes ?? []) {
      await tx.query(`with c as (insert into changes (org_id, vendor_id, report_id, kind, level, title, before, after, source_url) values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning id)
        insert into notifications (org_id, vendor_id, change_id) select $1, $2, id from c`, [vendor.org_id, vendor.id, id, c.kind, c.level, c.title, c.before, c.after, c.sourceUrl]);
    }
    if (compare) {
      for (const f of findings)
        await tx.query("insert into findings (org_id, vendor_id, screening_id, ref, check_name, kind, key, title, data, source, source_url, fetched_at) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
          [vendor.org_id, vendor.id, screeningId, f.ref, f.check, f.kind, f.key, f.title, JSON.stringify(f.data), f.source, f.sourceUrl, f.fetchedAt]);
      // Refreshes are due about a month later, spread over two days.
      await tx.query("update vendors set last_checked_at = $2, next_check_at = $2::timestamptz + interval '1 month' - random() * interval '2 days', registration_number = coalesce(registration_number, $3) where id = $1", [vendor.id, now, registrationNumber]);
    }
    await tx.query(`update screenings set status = $2, finished_at = coalesce(finished_at, now()),
      cost_usd = case when $4 then cost_usd + (select sum(cost_usd) from check_results where screening_id = $1) else cost_usd end + $3 where id = $1`,
      [screeningId, checks.some((c) => c.status === "failed") ? "partial" : "complete", summary.costUsd, compare]);
    await saveRisk(vendor.id, findings, decisions, risk, tx);
  });
}

const saveRisk = (vendorId: string, findings: Finding[], decisions: Decision[], risk: { level: string; label: string }, on: Queryable) =>
  on.query("update vendors set risk_level = $2, risk_label = $3, open_matches = $4 where id = $1",
    [vendorId, risk.level, risk.label, ofKind(findings, "sanction").filter((f) => matchState(f, decisions) === "possible").length]);

/** After a match decision: same findings, new risk, new PDF, no alert. */
export async function rebuildReport(vendorId: string, { complete }: Overrides = {}): Promise<void> {
  const [vendor] = await rows<VendorRow>("select * from vendors where id = $1", [vendorId]);
  const latest = vendor && (await latestReport(vendorId));
  if (!latest) return;
  await buildReport(vendor, latest.screening_id, complete, async (previous, decisions) => {
    const used = previous!.snapshot.decisions.length;
    if (decisions.length === used) return null;
    // Refs stay the same, so ids in the summary keep their meaning.
    return { findings: previous!.snapshot.findings, checks: previous!.snapshot.checks, compare: false };
  });
}

export class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

/** The risk changes at once. The worker writes the new report version right after. */
export async function decideMatch(user: { id: string; email: string; orgId: string }, findingId: string, decision: Decision["decision"], note: string): Promise<{ vendorId: string }> {
  const boss = await queue();
  return transaction(async (tx) => {
    const [finding] = await rows<{ vendor_id: string; key: string; title: string }>(
      "select vendor_id, key, title from findings where id = $1 and org_id = $2 and kind = 'sanction'", [findingId, user.orgId], tx);
    const latest = finding && (await latestReport(finding.vendor_id, tx));
    const current = ofKind(latest?.snapshot.findings ?? [], "sanction").find((f) => f.key === finding.key);
    if (!latest || !current) throw new RequestError("This match is not in the latest report. Reload the page.", 404);
    await tx.query("insert into match_decisions (org_id, vendor_id, match_key, source_hash, decision, note, user_id, user_email) values ($1, $2, $3, $4, $5, $6, $7, $8)",
      [user.orgId, finding.vendor_id, finding.key, current.data.sourceHash, decision, note, user.id, user.email]);
    const decisions = await loadDecisions(finding.vendor_id, tx);
    const { findings, checks } = latest.snapshot;
    await saveRisk(finding.vendor_id, findings, decisions, assessRisk(findings, checks, decisions, new Date()), tx);
    await audit(user.orgId, user.id, `match.${decision}`, finding.title, { note, vendorId: finding.vendor_id }, tx);
    await boss.send(REBUILD, { vendorId: finding.vendor_id }, { db: { executeSql: (text, values) => tx.query(text, values as unknown[]) } });
    return { vendorId: finding.vendor_id };
  });
}

/** The job gave up. The last report stays, and the user is told. */
export async function failScreening(screeningId: string, note: string): Promise<void> {
  await transaction(async (tx) => {
    const [s] = await rows<{ org_id: string; vendor_id: string; trigger: string }>(
      "update screenings set status = 'failed', note = $2, finished_at = now() where id = $1 and status in ('queued', 'running') returning org_id, vendor_id, trigger", [screeningId, note], tx);
    if (!s || s.trigger === "new") return;
    await tx.query(`with c as (insert into changes (org_id, vendor_id, kind, level, title, after) values ($1, $2, 'check_failed', 'medium', 'Refresh failed', $3) returning id)
      insert into notifications (org_id, vendor_id, change_id) select $1, $2, id from c`, [s.org_id, s.vendor_id, note]);
  });
}

/** Starts refreshes that are due, a few at a time, and clears screenings whose worker died. */
export async function startDueRefreshes(limit = 20): Promise<number> {
  const stuck = await rows<{ id: string }>("select id from screenings where status in ('queued', 'running') and created_at < now() - interval '2 hours'");
  for (const { id } of stuck) await failScreening(id, "The check stopped before it finished. Run it again.");
  // Moved a day ahead first, so a refresh that keeps failing is not started again every few minutes.
  const due = await rows<{ id: string }>(`update vendors set next_check_at = now() + interval '1 day' where id in
    (select id from vendors where not paused and next_check_at <= now() order by next_check_at limit $1 for update skip locked) returning id`, [limit]);
  for (const { id } of due) await startScreening(id, "scheduled");
  return due.length;
}

export const identityKey = (v: { country: string; region?: string | null; registrationNumber?: string | null; lei?: string | null; name: string }) =>
  [v.country, v.region, v.registrationNumber ? `id:${normalizeId(v.registrationNumber)}` : v.lei ? `lei:${v.lei}` : `name:${slug(v.name)}`].filter(Boolean).join("|");
