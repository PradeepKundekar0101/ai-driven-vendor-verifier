import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { chromium, type Page } from "playwright";
import { pool, reportFiles, rows } from "@/lib/db";
import { SAMPLES } from "@/lib/providers/sample";
import { queue } from "@/lib/queue";
import { identityKey, startScreening } from "@/lib/screening";

// Walks through the app as a user would, with throwaway accounts and sample companies.
// Needs the local Supabase, the worker and the web app. Run: pnpm e2e
const env = process.env as Record<string, string>;
const base = env.NEXT_PUBLIC_APP_URL, inbox = "http://127.0.0.1:55324/api/v1", out = env.SHOTS ?? "test-results";
const MAIL = "e2e.vendor-screening.test";
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(env.NEXT_PUBLIC_SUPABASE_URL + "/")) throw new Error("This test only runs on a local Supabase");
mkdirSync(out, { recursive: true });

const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }).auth.admin;
const browser = await chromium.launch();
const problems = new Set<string>();
let failed = 0;
const REPORT = { timeout: 60_000 }; // a report includes two live AI calls when there is a key
const ok = (name: string, pass: boolean, got: unknown = "") => { if (!pass) failed++; console.log(pass ? "PASS" : "FAIL", name, pass ? "" : got); };

type Account = { id: string; org: string; email: string; password: string };
async function account(): Promise<Account> {
  const email = `${randomUUID()}@${MAIL}`, password = randomUUID();
  const { data, error } = await admin.createUser({ email, password, email_confirm: true, user_metadata: { organization: "Walkthrough" } });
  if (error) throw error;
  const [{ org_id }] = await rows<{ org_id: string }>("select org_id from members where user_id = $1", [data.user.id]);
  return { id: data.user.id, org: org_id, email, password };
}
/** Adds a sample company and waits for its first report. */
async function sample(org: string, name: string): Promise<string> {
  const s = SAMPLES.find((x) => x.name.startsWith(name))!;
  const [{ id }] = await rows<{ id: string }>(
    `insert into vendors (org_id, name, country, region, registration_number, registry_source, registry_ref, identity_key, is_sample)
     values ($1, $2, $3, $4, $5, 'sample', $6, $7, true) returning id`, [org, s.name, s.country, s.region ?? null, s.registrationNumber, s.id, identityKey(s)]);
  await startScreening(id, "new");
  for (let i = 0; i < 240; i++) {
    if ((await rows("select 1 from reports where vendor_id = $1", [id])).length) return id;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("No report after 60 seconds. Is the worker running?");
}
async function page(width = 1280, height = 900) {
  const context = await browser.newContext({ viewport: { width, height } });
  context.setDefaultTimeout(15_000);
  const p = await context.newPage();
  p.on("console", (m) => m.type() === "error" && !m.text().includes("404") && problems.add(`${p.url()} ${m.text().slice(0, 300)}`));
  p.on("pageerror", (e) => problems.add(`${p.url()} ${e.message.slice(0, 300)}`));
  return p;
}
async function login(p: Page, a: { email: string; password: string }) {
  await p.goto(`${base}/login`); await p.getByLabel("Work email").fill(a.email); await p.getByLabel("Password").fill(a.password);
  await p.getByRole("button", { name: "Sign in" }).click(); await p.waitForURL("**/vendors");
}
async function mail(to: string, subject: RegExp) {
  for (let i = 0; i < 30; i++) {
    const list = await (await fetch(`${inbox}/search?query=${encodeURIComponent(`to:${to}`)}`)).json();
    const m = list.messages?.find((x: { Subject: string }) => subject.test(x.Subject));
    if (m) { const full = await (await fetch(`${inbox}/message/${m.ID}`)).json(); return (full.HTML as string).match(/href="([^"]+)"/)![1].replaceAll("&amp;", "&"); }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("no mail");
}
const flows: Record<string, () => Promise<void>> = {
  async review() {
    const p = await page(); const a = await account(); await login(p, a);
    await p.goto(`${base}/vendors/${await sample(a.org, "Elbquenz")}`);
    await p.screenshot({ path: `${out}/review-before.png`, fullPage: true });
    const before = await p.locator("tbody tr", { has: p.getByRole("link", { name: /as A4 PDF/ }) }).count();
    await p.getByRole("button", { name: "Not a match" }).click();
    ok("note is required", await p.getByRole("button", { name: "Not a match" }).isVisible());
    await p.getByLabel(/Say how you know/).fill("Different birth date and nationality in the passport copy.");
    await p.getByRole("button", { name: "Not a match" }).click();
    await p.getByRole("link", { name: `Version ${before + 1} as A4 PDF` }).waitFor(REPORT);
    ok("dismissed match lowers the risk", (await p.locator("main [aria-current]").textContent()) === "Low", await p.locator("main [aria-current]").textContent());
    const pdf = await p.request.get(`${base}${await p.getByRole("link", { name: `Version ${before + 1} as A4 PDF` }).getAttribute("href")}`);
    ok("PDF opens through a signed link", (await pdf.body()).subarray(0, 4).toString() === "%PDF", pdf.status());
    await p.screenshot({ path: `${out}/review-after.png`, fullPage: true });
  },
  async refresh() {
    const p = await page(); const a = await account(); await login(p, a);
    await p.goto(`${base}/vendors/${await sample(a.org, "Harbour")}`);
    await p.getByRole("button", { name: "Refresh now" }).click();
    await p.getByRole("heading", { name: "Checking for changes" }).waitFor(); await p.waitForTimeout(900);
    await p.screenshot({ path: `${out}/progress.png` });
    await p.getByRole("link", { name: "Version 2 as A4 PDF" }).waitFor(REPORT);
      await p.goto(`${base}/alerts`); await p.getByText("Unread").first().waitFor();
    await p.screenshot({ path: `${out}/alerts.png`, fullPage: true });
    await p.getByRole("button", { name: "Mark all as read" }).click(); await p.getByText("Unread").first().waitFor({ state: "detached" });
    ok("alerts are created and can be marked read", true);
  },
  async viewer() {
    const owner = await account(), a = await account(), p = await page();
    const v = await sample(owner.org, "Meghavrix");
    await login(p, a);
    ok("new account sees the empty state", await p.getByRole("heading", { name: "Screen your first vendor" }).isVisible());
    await p.goto(`${base}/vendors/${v}`); ok("another organization's vendor is not found", await p.getByText("This page does not exist").isVisible());
    ok("another organization's vendor cannot be refreshed", (await p.request.post(`${base}/api/vendors/${v}/refresh`)).status() === 404);
    await rows("update members set org_id = $1, role = 'viewer' where user_id = $2", [owner.org, a.id]);
    await p.goto(`${base}/vendors/${v}`); await p.getByRole("heading", { name: "Sanctions" }).waitFor();
    ok("a viewer reads but gets no action buttons", await p.getByRole("button", { name: /Refresh|Pause|Confirm match|Delete|Save/ }).count() === 0);
    const codes = [await p.request.post(`${base}/api/vendors/${v}/refresh`), await p.request.delete(`${base}/api/vendors/${v}`), await p.request.post(`${base}/api/vendors/search`, { data: { name: "abc", country: "GB" } })].map((r) => r.status());
    ok("the server refuses a viewer", codes.every((c) => c === 403), codes);
  },
  async signup() {
    const email = `${randomUUID()}@${MAIL}`, p = await page();
    await p.goto(`${base}/signup`); await p.getByLabel("Company name").fill("Walk test two"); await p.getByLabel("Work email").fill(email); await p.getByLabel("Password").fill("short");
    await p.getByRole("button", { name: "Create account" }).click(); await p.getByRole("alert").filter({ hasText: "10 characters" }).waitFor(); ok("short password is refused", true);
    await p.getByLabel("Company name").fill("Walk test two"); await p.getByLabel("Password").fill(randomUUID()); await p.getByRole("button", { name: "Create account" }).click(); await p.getByText("We sent a link").waitFor();
    await p.goto(await mail(email, /confirm/i)); ok("email link signs in", p.url() === `${base}/vendors`, p.url());
    // An analyst path: a sample search by the new organization, start, then delete.
    await p.goto(`${base}/vendors/new`); await p.getByLabel("Company name").fill("Calderwyn"); await p.getByLabel("Country").selectOption("GB"); await p.getByRole("button", { name: "Find company" }).click();
    await p.getByRole("radio").first().check(); await p.screenshot({ path: `${out}/candidates.png`, fullPage: true });
    await p.getByRole("button", { name: "Start screening" }).click(); await p.waitForURL(/vendors\/[0-9a-f-]{36}/); await p.getByRole("link", { name: "Version 1 as A4 PDF" }).waitFor(REPORT); const url = p.url();
    await p.goto(`${base}/vendors/new`); await p.getByLabel("Company name").fill("Calderwyn"); await p.getByLabel("Country").selectOption("GB"); await p.getByRole("button", { name: "Find company" }).click(); await p.getByRole("radio").first().check(); await p.getByRole("button", { name: "Start screening" }).click(); await p.waitForURL(url); ok("the same company opens the existing vendor", true);
    await p.locator("textarea[name=notes]").fill("Call them in January."); await p.getByRole("button", { name: "Save notes" }).click(); await p.getByText("Notes saved.").waitFor(); ok("notes are saved", true);
    await p.getByRole("button", { name: "Pause monthly checks" }).click(); await p.getByRole("button", { name: "Resume monthly checks" }).waitFor(); ok("pause works", true);
    await p.getByRole("button", { name: "Delete vendor" }).click(); await p.screenshot({ path: `${out}/delete.png` }); await p.getByRole("dialog").getByRole("button", { name: "Delete vendor" }).click(); await p.getByRole("heading", { name: "Screen your first vendor" }).waitFor(); ok("admin can delete a vendor", true);
    await p.locator("summary", { hasText: "Walk test two" }).click(); await p.getByRole("button", { name: "Sign out" }).click(); await p.waitForURL("**/login"); await p.goto(`${base}/vendors`); ok("signed out people go to sign-in", p.url().endsWith("/login"), p.url());
    await p.goto(`${base}/forgot`); await p.getByLabel("Work email").fill(email); await p.getByRole("button", { name: "Send reset link" }).click(); await p.getByText("a link is on its way").waitFor();
    await p.goto(await mail(email, /reset/i)); ok("reset link opens the form", p.url() === `${base}/reset`, p.url());
    const pw = randomUUID(); await p.getByLabel("Password").fill(pw); await p.getByRole("button", { name: "Save password" }).click(); await p.waitForURL("**/vendors");
    const q = await page(); await login(q, { email, password: pw }); ok("the new password works", true);
  },
  async phone() {
    const p = await page(375, 812); const a = await account(); await login(p, a);
    const paths = { list: "/vendors", vendor: `/vendors/${await sample(a.org, "Meghavrix")}`, new: "/vendors/new", alerts: "/alerts", sample: "/samples/harbour-finch?run=refresh" };
    for (const [n, path] of Object.entries(paths)) {
      await p.goto(base + path); await p.screenshot({ path: `${out}/phone-${n}.png`, fullPage: true });
      const wide = await p.evaluate(() => document.documentElement.scrollWidth); ok(`no sideways scroll on phone: ${n}`, wide <= 375, wide);
    }
  },
};
const results = await Promise.allSettled(Object.entries(flows).map(([name, flow]) => flow().catch((e) => { throw new Error(`${name}: ${e.message}`); })));
for (const r of results) if (r.status === "rejected") ok(r.reason.message.slice(0, 600), false);
ok("no errors in the browser console", problems.size === 0, [...problems]);

const orgs = (await rows<{ id: string }>("select id from organizations o where not exists (select 1 from members m join auth.users u on u.id = m.user_id where m.org_id = o.id and u.email not like $1) and (name like 'Walk%')", [`%@${MAIL}`])).map((o) => o.id);
const files = await rows<{ file_path: string }>("select r.file_path from reports r join vendors v on v.id = r.vendor_id where v.org_id = any($1)", [orgs]);
if (files.length) await reportFiles().remove(files.flatMap((f) => [`${f.file_path}-a4.pdf`, `${f.file_path}-letter.pdf`]));
for (const u of await rows<{ id: string }>("select id from auth.users where email like $1", [`%@${MAIL}`])) await admin.deleteUser(u.id);
await rows("delete from organizations where id = any($1)", [orgs]);
await browser.close();
await (await queue()).stop();
await pool().end();
process.exitCode = failed ? 1 : 0;
