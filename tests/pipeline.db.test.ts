import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool, reportFiles, rows } from "@/lib/db";
import { closeBrowser } from "@/lib/pdf";
import { SourceError } from "@/lib/providers/http";
import { sampleSources, type Sample } from "@/lib/providers/sample";
import type { Sources } from "@/lib/providers/types";
import { queue } from "@/lib/queue";
import { decideMatch, failScreening, rebuildReport, runScreening, startDueRefreshes, startScreening } from "@/lib/screening";
import type { Change, Snapshot } from "@/lib/types";

// Runs against the local Supabase. Stop the worker first, or it takes the jobs these tests start.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error("These tests only run against a local Supabase");
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } });
const TABLES = ["organizations", "members", "candidate_searches", "vendors", "screenings", "check_results", "findings", "match_decisions", "reports", "changes", "notifications", "audit_log"];

async function account(label: string) {
  const email = `${label}-${randomUUID()}@example.test`;
  const password = randomUUID();
  const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { organization: label } });
  if (error) throw error;
  const client = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  await client.auth.signInWithPassword({ email, password });
  const [{ org_id }] = await rows<{ org_id: string }>("select org_id from members where user_id = $1", [data.user.id]);
  return { id: data.user.id, email, orgId: org_id, client };
}
type Account = Awaited<ReturnType<typeof account>>;
let alice: Account, bob: Account;

const vendor = async (ref: Sample["id"], orgId = alice.orgId) =>
  (await rows<{ id: string }>("insert into vendors (org_id, name, country, registry_source, registry_ref, identity_key, is_sample) values ($1, $2, 'GB', 'sample', $2, $3, true) returning id", [orgId, ref, randomUUID()]))[0].id;
type Report = { version: number; risk_level: string; snapshot: Snapshot; file_path: string; model: string };
const reports = (id: string) => rows<Report>("select version, risk_level, snapshot, file_path, model from reports where vendor_id = $1 order by version", [id]);
const alerts = (id: string) => rows<Change>("select c.kind, c.level, c.title from notifications n join changes c on c.id = n.change_id where n.vendor_id = $1 order by c.title", [id]);
async function run(vendorId: string, sources?: Sources) {
  const { id } = await startScreening(vendorId, "refresh");
  await runScreening(id, { sources, complete: null });
  return id;
}
const sample = (ref: string, later = false) => sampleSources(ref, later, 0);

beforeAll(async () => { [alice, bob] = await Promise.all([account("alice"), account("bob")]); });
afterAll(async () => {
  for (const a of [alice, bob]) {
    const files = await rows<{ name: string }>("select name from storage.objects where bucket_id = 'reports' and name like $1", [`${a.orgId}/%`]);
    if (files.length) await reportFiles().remove(files.map((f) => f.name));
    await rows("delete from organizations where id = $1", [a.orgId]);
    await admin.auth.admin.deleteUser(a.id);
  }
  await (await queue()).stop();
  await closeBrowser();
  await pool().end();
});

describe("screening", () => {
  it("writes a report with PDFs, and a double click starts one screening", async () => {
    const id = await vendor("harbour-finch");
    const [a, b] = await Promise.all([startScreening(id, "new"), startScreening(id, "new")]);
    expect(a.id).toBe(b.id);
    expect([a.started, b.started].sort()).toEqual([false, true]);
    await runScreening(a.id, { sources: sample("harbour-finch"), complete: null });
    await runScreening(a.id, { sources: sample("harbour-finch"), complete: null }); // the queue may deliver a job twice
    const [report, ...more] = await reports(id);
    expect(more).toEqual([]);
    expect(report).toMatchObject({ version: 1, risk_level: "low" });
    expect(await alerts(id)).toEqual([]);
    for (const size of ["a4", "letter"]) {
      const { data } = await reportFiles().download(`${report.file_path}-${size}.pdf`);
      expect(Buffer.from(await data!.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    }
    await expect(rows("update reports set risk_level = 'low' where vendor_id = $1", [id])).rejects.toThrow("never change");
  });

  it("finds changes once, and stays quiet when nothing changed", async () => {
    const id = await vendor("harbour-finch");
    await run(id, sample("harbour-finch"));
    await run(id, sample("harbour-finch", true));
    expect((await alerts(id)).map((a) => a.title)).toEqual(["Director added", "Director removed", "Registered address changed"]);
    await run(id, sample("harbour-finch", true));
    expect(await alerts(id)).toHaveLength(3);
    expect((await reports(id)).at(-1)!.snapshot.changes).toEqual([]);
  });

  it("keeps old findings when a source is down, with no false removal", async () => {
    const id = await vendor("meghavrix");
    const good = sample("meghavrix");
    const down: Sources = { ...good, registry: async () => { throw new SourceError("Registry is down"); }, sanctions: async () => { throw new SourceError("Sanctions is down"); } };
    await run(id, good);
    const first = (await reports(id))[0];
    await run(id, down);
    await run(id, down);
    const [, second, third] = await reports(id);
    expect(second.risk_level).toBe("high");
    expect(second.snapshot.findings.map((f) => f.key).sort()).toEqual(first.snapshot.findings.map((f) => f.key).sort());
    const date = first.snapshot.checks.find((c) => c.name === "sanctions")!.fetchedAt;
    for (const r of [second, third]) expect(r.snapshot.checks.find((c) => c.name === "sanctions")).toMatchObject({ status: "failed", staleFrom: date });
    expect((await alerts(id)).map((a) => [a.kind, a.level])).toEqual(Array(4).fill(["check_failed", "medium"]));
    await run(id, good);
    expect(await alerts(id)).toHaveLength(4);
    expect((await rows("select status from screenings where vendor_id = $1 order by created_at", [id])).map((s) => s.status)).toEqual(["complete", "partial", "partial", "complete"]);
  });

  it("checks at most 50 names for sanctions, owners before directors, and says so", async () => {
    const id = await vendor("harbour-finch");
    const base = sample("harbour-finch");
    let asked: string[] = [];
    await run(id, { ...base,
      registry: async () => ({ ...(await base.registry())!, directors: { status: "done", items: Array.from({ length: 80 }, (_, i) => ({ name: `Member ${i}`, role: "LLP member", appointedOn: null })) },
        owners: { status: "done", items: [{ name: "Owner One", percentMin: 25, percentText: "25%" }] } }),
      sanctions: async (_, subjects) => { asked = subjects.map((s) => s.name); return { matches: [], hidden: [], source: "Test", sourceUrl: "", raw: {}, costUsd: 0 }; } });
    expect(asked).toHaveLength(50);
    expect(asked[1]).toBe("Owner One");
    const [report] = await reports(id);
    expect(report.risk_level).toBe("incomplete");
    expect(report.snapshot.checks.find((c) => c.name === "sanctions")).toMatchObject({ unjudged: 32, partial: expect.stringContaining("50 of 82 names") });
  });

  it("a first check with sources down is Incomplete, never Low", async () => {
    const id = await vendor("harbour-finch");
    await run(id, { ...sample("harbour-finch"), sanctions: async () => { throw new SourceError("OpenSanctions is not connected yet"); } });
    expect((await reports(id))[0].risk_level).toBe("incomplete");
  });

  it("a match decision changes the risk and adds a version, and a dismissal lasts", async () => {
    const id = await vendor("meghavrix");
    await run(id, sample("meghavrix"));
    const finding = async () => (await rows<{ id: string }>("select id from findings where vendor_id = $1 and kind = 'sanction' order by fetched_at desc limit 1", [id]))[0].id;
    await expect(decideMatch({ ...bob, orgId: bob.orgId }, await finding(), "dismissed", "x")).rejects.toThrow("not in the latest report");
    await decideMatch(alice, await finding(), "dismissed", "Different company, other country");
    expect((await rows("select risk_level, open_matches from vendors where id = $1", [id]))[0]).toEqual({ risk_level: "low", open_matches: 0 });
    await rebuildReport(id, { complete: null });
    await rebuildReport(id, { complete: null });
    const all = await reports(id);
    expect(all.map((r) => r.risk_level)).toEqual(["high", "low"]);
    expect(all[1].snapshot.decisions[0].note).toContain("Different company");
    await run(id, sample("meghavrix"));
    expect((await reports(id)).at(-1)!.risk_level).toBe("low");
    expect(await alerts(id)).toEqual([]);
  });

  it("gives one alert for a new match, not a second one for the risk", async () => {
    const id = await vendor("tanjong-reeflow");
    await run(id, sample("tanjong-reeflow"));
    await run(id, sample("tanjong-reeflow", true));
    expect((await alerts(id)).map((a) => [a.kind, a.level])).toEqual([["sanction", "critical"]]);
  });

  it("a crash keeps the last report and tells the user", async () => {
    const id = await vendor("harbour-finch");
    await run(id, sample("harbour-finch"));
    const { id: screening } = await startScreening(id, "refresh");
    await expect(runScreening(screening, { sources: { ...sample("harbour-finch"), news: async () => { throw new TypeError("bug"); } }, complete: null })).rejects.toThrow("bug");
    await failScreening(screening, "Something went wrong");
    expect(await reports(id)).toHaveLength(1);
    expect((await alerts(id)).map((a) => a.title)).toEqual(["Refresh failed"]);
    expect((await startScreening(id, "refresh")).started).toBe(true);
  });

  it("starts due refreshes, but not for paused vendors", async () => {
    const [due, paused] = [await vendor("harbour-finch"), await vendor("harbour-finch")];
    await rows("update vendors set next_check_at = '2000-01-01', paused = (id = $2) where id in ($1, $2)", [due, paused]);
    await startDueRefreshes();
    expect(await rows("select vendor_id, trigger from screenings where vendor_id in ($1, $2)", [due, paused])).toEqual([{ vendor_id: due, trigger: "scheduled" }]);
    expect(await startDueRefreshes()).toBe(0);
  });
});

describe("organizations are isolated", () => {
  it("shows members their own rows only, in every table, and lets nobody write directly", async () => {
    await rows("insert into candidate_searches (org_id, query, candidates) values ($1, '{}', '[]')", [alice.orgId]);
    await rows("insert into audit_log (org_id, action) values ($1, 'test')", [alice.orgId]);
    const anonymous = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
    for (const table of TABLES) {
      const column = table === "check_results" ? "id" : table === "members" ? "user_id" : "id";
      const key = table === "organizations" ? "id" : "org_id";
      const own = await alice.client.from(table).select(column).eq(key, alice.orgId);
      expect(own.data?.length, `${table}: own rows`).toBeGreaterThan(0);
      expect((await bob.client.from(table).select(column).eq(key, alice.orgId)).data, `${table}: other rows`).toEqual([]);
      expect((await anonymous.from(table).select(column)).error, `${table}: anonymous`).not.toBeNull();
      expect((await alice.client.from(table).delete().eq(key, alice.orgId)).error, `${table}: delete`).not.toBeNull();
    }
    const listed = await rows<{ tablename: string }>("select tablename from pg_tables where schemaname = 'public'");
    expect(listed.map((t) => t.tablename).sort()).toEqual([...TABLES].sort());
  });
  it("keeps raw source answers on the server", async () => {
    expect((await alice.client.from("check_results").select("raw")).error).not.toBeNull();
  });
  it("keeps files private to the organization", async () => {
    const [{ file_path }] = await rows<{ file_path: string }>("select file_path from reports where org_id = $1 limit 1", [alice.orgId]);
    const file = `${file_path}-a4.pdf`;
    expect((await alice.client.storage.from("reports").createSignedUrl(file, 60)).error).toBeNull();
    expect((await bob.client.storage.from("reports").createSignedUrl(file, 60)).error).not.toBeNull();
    expect((await bob.client.storage.from("reports").download(file)).error).not.toBeNull();
    expect((await fetch(`${url}/storage/v1/object/public/reports/${file}`)).ok).toBe(false);
    expect((await alice.client.storage.from("reports").upload(`${alice.orgId}/x.pdf`, Buffer.from("x"))).error).not.toBeNull();
  });
});
