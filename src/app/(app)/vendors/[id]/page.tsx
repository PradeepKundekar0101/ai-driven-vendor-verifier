import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChangeList, CheckMark, ExternalLink, Name, Notice, RiskTag, SampleNote, Verdict } from "@/components/ui";
import { countryName, US_STATES } from "@/lib/countries";
import { capitalize, formatDate, formatDateTime } from "@/lib/format";
import { decisionFor, matchState } from "@/lib/matching";
import { MATCH_TEXT, noMatchText, partialNewsText, statusText } from "@/lib/report-html";
import { can, requireMember } from "@/lib/session";
import { userClient } from "@/lib/supabase";
import { CHECK_LABELS, ofKind, type Check, type CheckName, type Decision, type Finding, type Sentence, type Snapshot } from "@/lib/types";
import { AutoReload, DeleteVendor, MatchReview, Notes, Progress, VendorActions } from "./actions";

type Props = { params: Promise<{ id: string }> };
const load = async (id: string) => {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  return (await (await userClient()).from("vendors").select("*").eq("id", id).maybeSingle()).data;
};
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: (await load((await params).id))?.name ?? "Vendor" };
}

export default async function VendorPage({ params }: Props) {
  const member = await requireMember();
  const vendor = await load((await params).id);
  if (!vendor) notFound();
  const supabase = await userClient();
  const id = vendor.id;
  const [reports, latest, screenings, decided, changes] = await Promise.all([
    supabase.from("reports").select("id, version, risk_label, created_at").eq("vendor_id", id).order("version", { ascending: false }),
    supabase.from("reports").select("screening_id, rule, summary, snapshot").eq("vendor_id", id).order("version", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("screenings").select("id, status, note").eq("vendor_id", id).order("created_at", { ascending: false }).limit(1),
    supabase.from("match_decisions").select("match_key, source_hash, decision, note, user_email, created_at").eq("vendor_id", id).order("created_at"),
    supabase.from("changes").select("id, level, title, before, after, source_url, created_at").eq("vendor_id", id).order("created_at", { ascending: false }).limit(100),
  ]);
  const failed = [reports, latest, screenings, decided, changes].find((r) => r.error);
  if (failed) throw failed.error;

  const screening = screenings.data![0];
  const checking = screening && ["queued", "running"].includes(screening.status);
  const editor = can(member, "analyst");
  const decisions: Decision[] = decided.data!.map((d) => ({ matchKey: d.match_key, sourceHash: d.source_hash, decision: d.decision, note: d.note, userEmail: d.user_email, createdAt: d.created_at }));
  const snapshot = latest.data?.snapshot as Snapshot | undefined;
  const pdfPending = !checking && snapshot !== undefined && decisions.length > snapshot.decisions.length;

  const matches = ofKind(snapshot?.findings ?? [], "sanction");
  const { data: matchRows } = matches.length
    ? await supabase.from("findings").select("id, key").eq("screening_id", latest.data!.screening_id).eq("kind", "sanction") : { data: [] };

  return (
    <>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="min-w-0 max-w-2xl">
          <Link href="/vendors" className="hint mb-3 inline-flex items-center gap-1.5 hover:text-ink"><svg viewBox="0 0 8 12" className="h-2.5" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6.5 1.5 2 6l4.5 4.5" /></svg>All vendors</Link>
          <h1 className="break-words"><Name>{vendor.name}</Name></h1>
          <p className="mt-1.5 text-muted">{vendor.region ? `${US_STATES[vendor.region] ?? vendor.region}, ` : ""}{countryName(vendor.country)}, registration number {vendor.registration_number ?? "not available"}</p>
          {vendor.is_sample && <p className="mt-2.5 flex flex-wrap items-center gap-2"><SampleNote /><span className="hint">This company and its findings are invented.</span></p>}
        </div>
        {editor && <VendorActions id={id} paused={vendor.paused} checking={checking} />}
      </div>

      {checking && <Progress screeningId={screening.id} first={!snapshot} />}
      {screening?.status === "failed" && <div className="mb-6"><Notice tone="critical" role="alert"><strong className="font-semibold">The last check failed.</strong> {screening.note} {snapshot && "The report below is the last good one."}</Notice></div>}
      {!checking && !snapshot && screening?.status !== "failed" && <p className="sheet mb-6 px-6 py-16 text-center text-muted">This vendor has not been checked yet.</p>}

      {/* On a phone the side panel sits between the summary and the evidence. On a wide screen the two sheets join up. */}
      <div className="grid items-start gap-x-8 max-lg:gap-y-8 lg:grid-cols-[minmax(0,1fr)_20rem] lg:grid-rows-[auto_1fr]">
        {snapshot && latest.data && (
          <div className="sheet overflow-hidden lg:rounded-b-none lg:border-b-0">
            <Verdict level={vendor.risk_level} label={vendor.risk_label} rule={pdfPending ? "Your decision is saved. The report is being updated." : latest.data.rule} />
            {pdfPending && <AutoReload />}
            <Summary sentences={latest.data.summary} />
          </div>
        )}

        {snapshot && (
          <aside className="space-y-10 lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pb-2">
            <Checks snapshot={snapshot} />
            {reports.data!.length > 0 && (
              <section><h2 className="mb-3">Reports</h2>
                <table className="w-full text-sm"><thead className="sr-only"><tr><th>Version</th><th>Risk</th><th>PDF</th></tr></thead><tbody>
                  {reports.data!.map((r) => <tr key={r.id} className="*:border-t *:border-line *:py-2.5 *:align-top"><td className="pr-3"><span className="font-medium">Version {r.version}</span><span className="hint block">{formatDate(r.created_at)}, {r.risk_label}</span></td>
                    <td className="whitespace-nowrap text-right">{[["a4", "A4"], ["letter", "Letter"]].map(([size, label]) => <a key={size} className="link ml-3" href={`/api/reports/${r.id}/pdf?size=${size}`} target="_blank" rel="noopener" aria-label={`Version ${r.version} as ${label} PDF`}>{label}</a>)}</td></tr>)}
                </tbody></table></section>
            )}
          </aside>
        )}

        <div className={`sheet divide-y divide-line lg:col-start-1 ${snapshot ? "lg:rounded-t-none" : ""}`}>
          {snapshot && <>
            <Section id="sanctions" title="Sanctions" check={find(snapshot, "sanctions")} empty={noMatchText(snapshot.checks, snapshot.findings)} has={matches.length > 0}>
              {matches.length > 0 && <div className="space-y-10">{matches.map((f) => {
                const state = matchState(f, decisions);
                const decision = decisionFor(f, decisions);
                const rowId = matchRows?.find((r) => r.key === f.key)?.id;
                return (
                  <article key={f.key} id={f.ref}>
                    <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1.5"><h3 className="text-base"><Name>{f.data.subject}</Name></h3><RiskTag level={state === "dismissed" ? "incomplete" : state === "confirmed" ? "critical" : "high"} label={MATCH_TEXT[state]} /></div>
                    <table className="cells w-full table-fixed break-words">
                      <thead><tr><th className="w-1/4">Compare</th><th>Vendor side</th><th>Sanctions record</th></tr></thead>
                      <tbody>
                        <tr><td className="text-muted">Name</td><td><Name>{f.data.subject}</Name></td><td><Name>{f.data.entityName}</Name></td></tr>
                        <tr><td className="text-muted">Role, list</td><td>{f.data.subjectType === "company" ? "The vendor" : capitalize(f.data.subjectType)}{f.data.subjectType === "owner" && (f.data.ownerPercent === null ? ", share not stated" : `, at least ${f.data.ownerPercent}%`)}</td><td>{f.data.lists.join(", ")}</td></tr>
                        <tr><td className="text-muted">Why it matched</td><td>{f.data.reason}</td><td>Score {f.data.score.toFixed(2)}, <ExternalLink href={f.sourceUrl}>open the record</ExternalLink></td></tr>
                      </tbody>
                    </table>
                    {decision && <p className="mt-4 rounded-lg bg-ground px-4 py-3">{decision.note}<span className="hint mt-1 block break-words">{decision.userEmail}, {formatDateTime(decision.createdAt)}</span></p>}
                    {editor && !checking && rowId && <MatchReview id={rowId} subject={f.data.subject} current={decision?.decision ?? null} />}
                  </article>
                );
              })}</div>}
            </Section>
            <Findings snapshot={snapshot} />
            <section className={BLOCK}><h2 className="mb-4">Change history</h2>
              {changes.data!.length === 0 ? <p className="text-muted">Nothing has changed since the first report.</p> : <ChangeList items={changes.data!} />}</section>
          </>}
          <section className={BLOCK}><h2 className="mb-4">Notes</h2>{editor ? <Notes id={id} notes={vendor.notes} /> : <p className="whitespace-pre-wrap">{vendor.notes || "No notes."}</p>}</section>
        </div>
      </div>
      {can(member, "admin") && !checking && <DeleteVendor id={id} name={vendor.name} />}
    </>
  );
}

const BLOCK = "p-6 sm:p-8";
const find = (s: Snapshot, name: CheckName) => s.checks.find((c) => c.name === name)!;

const Ref = ({ id }: { id: string }) => <a href={`#${id}`} className="ml-1 rounded bg-ground px-1.5 py-0.5 text-xs tabular-nums text-muted transition-colors hover:bg-line hover:text-ink">{id}</a>;

function Summary({ sentences }: { sentences: Sentence[] }) {
  return (
    <section className={BLOCK}><h2 className="mb-4">Summary</h2>
      <ul className="max-w-[65ch] space-y-3">{sentences.map((s, i) => <li key={i}>{s.text}{"\u00a0"}{s.refs.map((ref) => <Ref key={ref} id={ref} />)}</li>)}</ul></section>
  );
}

/** What was checked, and the way to each part of the report. */
function Checks({ snapshot }: { snapshot: Snapshot }) {
  return (
    <section><h2 className="mb-3">Checks</h2>
      <ul>{snapshot.checks.map((c, i) => (
        <li key={c.name} id={`C${i + 1}`} className="flex gap-3 border-t border-line py-2.5">
          <CheckMark check={c} />
          <div className="min-w-0 text-sm leading-5">
            <p><a href={`#${c.name}`} className="font-medium hover:underline">{CHECK_LABELS[c.name]}</a>{(c.partial || c.status !== "done") && <span className={c.status === "failed" ? "text-critical" : "text-muted"}>, {statusText(c).toLowerCase()}</span>}{c.status === "done" && !c.partial && <span className="sr-only">, done</span>}</p>
            <p className="hint">{c.error ? `${c.error}.` : c.status === "not_available" ? "The source does not provide this." : <><ExternalLink href={c.sourceUrl}>{c.source}</ExternalLink>, {formatDateTime(c.fetchedAt)}</>}</p>
          </div>
        </li>))}</ul></section>
  );
}

/** An unfinished check is always named, and never reads as "nothing found". */
function Section({ id, title, check, empty, has, children }: { id: CheckName; title: string; check: Check; empty: string; has: boolean; children?: React.ReactNode }) {
  return (
    <section id={id} className={BLOCK}><h2 className="mb-4">{title}</h2>
      {check.status === "failed" && <div className="mb-5"><Notice tone="critical"><strong className="font-semibold">This check did not finish.</strong> {check.error}.{check.staleFrom && ` The result below is from ${formatDate(check.staleFrom)}.`}</Notice></div>}
      {check.status === "not_available" && <p className="text-muted">Not available from this source.</p>}
      {check.partial && <div className="mb-5"><Notice><strong className="font-semibold">This check is not complete.</strong> {check.partial}</Notice></div>}
      {check.status === "done" && !has && <p>{check.partial ? partialNewsText(check) : check.note ?? empty}</p>}
      {children}
    </section>
  );
}
const Source = ({ f }: { f: Finding }) => <span className="text-sm text-muted"><ExternalLink href={f.sourceUrl}>{f.source}</ExternalLink><span className="ml-2 text-xs tabular-nums">{f.ref}</span></span>;

function Findings({ snapshot }: { snapshot: Snapshot }) {
  const { findings } = snapshot;
  const [company] = ofKind(findings, "company");
  const [missing] = ofKind(findings, "not_found");
  const directors = ofKind(findings, "director");
  const owners = ofKind(findings, "owner");
  const relatives = ofKind(findings, "relative");
  const news = ofKind(findings, "news").toSorted((a, b) => b.data.date.localeCompare(a.data.date));
  return (
    <>
      <Section id="news" title="Negative news" check={find(snapshot, "news")} empty="No negative news about this company was found in the last 24 months." has={news.length > 0}>
        {news.length > 0 && <div className="divide-y divide-line">{news.map((f) => (
          <article key={f.key} id={f.ref} className="grid gap-x-6 gap-y-1 py-4 first:pt-0 last:pb-0 sm:grid-cols-[7rem_1fr]">
            <p className="hint sm:pt-0.5">{formatDate(f.data.date)}</p>
            <div><p className="font-medium">{f.data.line}</p>
              <p className="hint mt-1">{capitalize(f.data.category)}, {f.data.stage}</p>
              <p className="mt-1 break-words"><Source f={f} />{f.data.urls.length > 1 && <span className="hint">{f.data.urls.slice(1).map((u, i) => <span key={u}>, <ExternalLink href={u}>article {i + 2}</ExternalLink></span>)}</span>}</p></div>
          </article>))}</div>}
      </Section>
      <Section id="registry" title="Company details" check={find(snapshot, "registry")} empty="" has>
        {missing && <p id={missing.ref}>No registry record was found for <Name>{missing.data.searchedName}</Name>.</p>}
        {company && <dl id={company.ref} className="-my-2 grid sm:grid-cols-[13rem_1fr]">
          {([["Registered name", <Name key="n">{company.data.name}</Name>], ["Status", company.data.statusText], ["Registration number", company.data.registrationNumber ?? "Not available"], ["Registered address", <Name key="a">{company.data.address ?? "Not available"}</Name>],
            ["Registered on", formatDate(company.data.incorporatedOn)], ["Previous names", company.data.previousNames.length ? company.data.previousNames.map((n) => <span key={n} className="block"><Name>{n}</Name></span>) : "None listed"],
            ...(company.data.lei ? [["LEI", company.data.lei]] : []), ["Source", <Source key="s" f={company} />]] as [string, React.ReactNode][])
            .map(([label, value]) => <div key={label} className="contents"><dt className="pt-2 text-muted sm:py-2">{label}</dt><dd className="min-w-0 break-words pb-2 sm:py-2">{value}</dd></div>)}
        </dl>}
      </Section>
      <Section id="directors" title="Directors" check={find(snapshot, "directors")} empty="The registry lists no current director." has={directors.length > 0}>
        {directors.length > 0 && <table className="cells stack w-full break-words"><thead><tr><th>Name</th><th>Role</th><th>Appointed</th><th>Source</th></tr></thead><tbody>
          {directors.map((f) => <tr key={f.key} id={f.ref}><td className="font-medium sm:w-2/5"><Name>{f.data.name}</Name></td><td>{f.data.role}</td><td>{formatDate(f.data.appointedOn)}</td><td><Source f={f} /></td></tr>)}</tbody></table>}
      </Section>
      <Section id="ownership" title="Ownership" check={find(snapshot, "ownership")} empty="The registry lists no owner." has={owners.length > 0}>
        {owners.length > 0 && <table className="cells stack w-full break-words"><thead><tr><th>Owner</th><th>Share</th><th>Source</th></tr></thead><tbody>
          {owners.map((f) => <tr key={f.key} id={f.ref}><td className="font-medium sm:w-2/5"><Name>{f.data.name}</Name></td><td>{f.data.percentText ?? "Not stated"}</td><td><Source f={f} /></td></tr>)}</tbody></table>}
        {relatives.length > 0 && <><h3 className="mb-3 mt-8">Group companies</h3><table className="cells stack w-full break-words"><thead><tr><th>Company</th><th>Relation</th><th>Source</th></tr></thead><tbody>
          {relatives.map((f) => <tr key={f.key} id={f.ref}><td className="font-medium sm:w-2/5"><Name>{f.data.name}</Name></td><td>{capitalize(f.data.relation)}</td><td><Source f={f} /></td></tr>)}</tbody></table></>}
      </Section>
    </>
  );
}
