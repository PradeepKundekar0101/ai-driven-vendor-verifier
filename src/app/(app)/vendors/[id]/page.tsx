import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ChangeList, ExternalLink, Name, RiskScale, SampleNote } from "@/components/ui";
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
      <div className="mb-8 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="min-w-0 max-w-2xl">
          <h1 className="break-words"><Name>{vendor.name}</Name></h1>
          <p className="mt-1 text-lg text-muted">{vendor.region ? `${US_STATES[vendor.region] ?? vendor.region}, ` : ""}{countryName(vendor.country)}, registration number {vendor.registration_number ?? "not available"}</p>
          {vendor.is_sample && <p className="mt-2"><SampleNote /> <span className="hint">This company and its findings are invented.</span></p>}
        </div>
        {editor && <VendorActions id={id} paused={vendor.paused} checking={checking} />}
      </div>

      {checking && <Progress screeningId={screening.id} first={!snapshot} />}
      {screening?.status === "failed" && <p role="alert" className="mb-8 border-l-4 border-critical pl-4"><strong>The last check failed.</strong> {screening.note} {snapshot && "The report below is the last good one."}</p>}

      {snapshot && latest.data && (
        <>
          <RiskScale level={vendor.risk_level} label={vendor.risk_label} rule={pdfPending ? "Your decision is saved. The report is being updated." : latest.data.rule} />
          {pdfPending && <AutoReload />}
          <Report snapshot={snapshot} summary={latest.data.summary} />

          <Section title="Sanctions" check={find(snapshot, "sanctions")} empty={noMatchText(snapshot.checks, snapshot.findings)} has={matches.length > 0}>
            {matches.map((f) => {
              const state = matchState(f, decisions);
              const decision = decisionFor(f, decisions);
              const rowId = matchRows?.find((r) => r.key === f.key)?.id;
              return (
                <article key={f.key} id={f.ref} className={`mb-6 border-l-4 pl-4 ${state === "dismissed" ? "border-line" : state === "confirmed" ? "border-critical" : "border-high"}`}>
                  <h3 className="text-lg"><Name>{f.data.subject}</Name></h3>
                  <p className="mb-2 font-semibold">{MATCH_TEXT[state]}</p>
                  <table className="cells w-full table-fixed break-words">
                    <thead><tr><th className="w-1/4">Compare</th><th>Vendor side</th><th>Sanctions record</th></tr></thead>
                    <tbody>
                      <tr><td className="text-muted">Name</td><td><Name>{f.data.subject}</Name></td><td><Name>{f.data.entityName}</Name></td></tr>
                      <tr><td className="text-muted">Role, list</td><td>{f.data.subjectType === "company" ? "The vendor" : capitalize(f.data.subjectType)}{f.data.subjectType === "owner" && (f.data.ownerPercent === null ? ", share not stated" : `, at least ${f.data.ownerPercent}%`)}</td><td>{f.data.lists.join(", ")}</td></tr>
                      <tr><td className="text-muted">Why it matched</td><td>{f.data.reason}</td><td>Score {f.data.score.toFixed(2)}, <ExternalLink href={f.sourceUrl}>open the record</ExternalLink></td></tr>
                    </tbody>
                  </table>
                  {decision && <p className="mt-2">{decision.userEmail} on {formatDateTime(decision.createdAt)}: {decision.note}</p>}
                  {editor && !checking && rowId && <MatchReview id={rowId} subject={f.data.subject} current={decision?.decision ?? null} />}
                </article>
              );
            })}
          </Section>
          <Findings snapshot={snapshot} />
        </>
      )}

      {!checking && !snapshot && screening?.status !== "failed" && <p className="text-lg">This vendor has not been checked yet.</p>}

      {reports.data!.length > 0 && (
        <section className="mt-12"><h2 className="mb-3">Reports</h2>
          <table className="cells w-full"><thead><tr><th>Version</th><th>Created</th><th>Risk</th><th>PDF</th></tr></thead><tbody>
            {reports.data!.map((r) => <tr key={r.id}><td className="tabular-nums">{r.version}</td><td>{formatDateTime(r.created_at)}</td><td>{r.risk_label}</td>
              <td className="whitespace-nowrap">{[["a4", "A4"], ["letter", "Letter"]].map(([size, label]) => <a key={size} className="link mr-3" href={`/api/reports/${r.id}/pdf?size=${size}`} target="_blank" rel="noopener" aria-label={`Version ${r.version} as ${label} PDF`}>{label}</a>)}</td></tr>)}
          </tbody></table></section>
      )}
      {snapshot && (
        <section className="mt-12"><h2 className="mb-3">Change history</h2>
          {changes.data!.length === 0 ? <p>Nothing has changed since the first report.</p> : <ChangeList items={changes.data!} />}</section>
      )}
      <section className="mt-12 max-w-2xl"><h2 className="mb-3">Notes</h2>{editor ? <Notes id={id} notes={vendor.notes} /> : <p className="whitespace-pre-wrap">{vendor.notes || "No notes."}</p>}</section>
      {can(member, "admin") && !checking && <DeleteVendor id={id} name={vendor.name} />}
    </>
  );
}

const find = (s: Snapshot, name: CheckName) => s.checks.find((c) => c.name === name)!;

function Report({ snapshot, summary }: { snapshot: Snapshot; summary: Sentence[] }) {
  return (
    <div className="mt-10 grid gap-10 md:grid-cols-[3fr_2fr]">
      <section><h2 className="mb-3">Summary</h2>
        <ul className="space-y-2.5">{summary.map((s, i) => <li key={i}>{s.text}{"\u00a0"}{s.refs.map((ref) => <a key={ref} href={`#${ref}`} className="mr-1 rounded-sm border border-line px-1 text-xs text-muted hover:border-ink">{ref}</a>)}</li>)}</ul></section>
      <section><h2 className="mb-3">Checks</h2>
        <dl>{snapshot.checks.map((c, i) => (
          <div key={c.name} id={`C${i + 1}`} className="grid grid-cols-[1fr_auto] gap-x-4 border-t border-line py-2">
            <dt className="font-semibold">{CHECK_LABELS[c.name]}</dt><dd className={c.status === "failed" ? "font-semibold text-critical" : ""}>{statusText(c)}</dd>
            <dd className="hint col-span-2">{c.error ? `${c.error}.` : c.status === "not_available" ? "The source does not provide this." : <><ExternalLink href={c.sourceUrl}>{c.source}</ExternalLink>, {formatDateTime(c.fetchedAt)}</>}</dd>
          </div>))}</dl></section>
    </div>
  );
}

/** An unfinished check is always named, and never reads as "nothing found". */
function Section({ title, check, empty, has, children }: { title: string; check: Check; empty: string; has: boolean; children?: React.ReactNode }) {
  return (
    <section className="mt-12"><h2 className="mb-3">{title}</h2>
      {check.status === "failed" && <p className="mb-3 border-l-4 border-critical pl-4"><strong>This check did not finish.</strong> {check.error}.{check.staleFrom && ` The result below is from ${formatDate(check.staleFrom)}.`}</p>}
      {check.status === "not_available" && <p>Not available from this source.</p>}
      {check.partial && <p className="mb-3 border-l-4 border-medium pl-4"><strong>This check is not complete.</strong> {check.partial}</p>}
      {check.status === "done" && !has && <p>{check.partial ? partialNewsText(check) : check.note ?? empty}</p>}
      {children}
    </section>
  );
}
const Source = ({ f }: { f: Finding }) => <><span className="mr-1 rounded-sm border border-line px-1 text-xs text-muted">{f.ref}</span><ExternalLink href={f.sourceUrl}>{f.source}</ExternalLink></>;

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
      <Section title="Negative news" check={find(snapshot, "news")} empty="No negative news about this company was found in the last 24 months." has={news.length > 0}>
        {news.map((f) => (
          <article key={f.key} id={f.ref} className="border-t border-line py-3">
            <p className="font-semibold">{f.data.line}</p>
            <p className="hint">{formatDate(f.data.date)}, {capitalize(f.data.category)}, {f.data.stage}. <Source f={f} />{f.data.urls.slice(1).map((u, i) => <span key={u}>, <ExternalLink href={u}>article {i + 2}</ExternalLink></span>)}</p>
          </article>))}
      </Section>
      <Section title="Company details" check={find(snapshot, "registry")} empty="" has>
        {missing && <p id={missing.ref}>No registry record was found for <Name>{missing.data.searchedName}</Name>.</p>}
        {company && <dl id={company.ref} className="grid sm:grid-cols-[14rem_1fr]">
          {([["Registered name", <Name key="n">{company.data.name}</Name>], ["Status", company.data.statusText], ["Registration number", company.data.registrationNumber ?? "Not available"], ["Registered address", <Name key="a">{company.data.address ?? "Not available"}</Name>],
            ["Registered on", formatDate(company.data.incorporatedOn)], ["Previous names", company.data.previousNames.length ? company.data.previousNames.map((n) => <span key={n} className="block"><Name>{n}</Name></span>) : "None listed"],
            ...(company.data.lei ? [["LEI", company.data.lei]] : []), ["Source", <Source key="s" f={company} />]] as [string, React.ReactNode][])
            .map(([label, value]) => <div key={label} className="contents"><dt className="border-t border-line pt-2 text-muted sm:py-2">{label}</dt><dd className="break-words pb-2 sm:border-t sm:border-line sm:py-2">{value}</dd></div>)}
        </dl>}
      </Section>
      <Section title="Directors" check={find(snapshot, "directors")} empty="The registry lists no current director." has={directors.length > 0}>
        {directors.length > 0 && <table className="cells w-full break-words"><thead><tr><th>Name</th><th>Role</th><th>Appointed</th><th>Source</th></tr></thead><tbody>
          {directors.map((f) => <tr key={f.key} id={f.ref}><td className="w-2/5 font-semibold wrap-anywhere"><Name>{f.data.name}</Name></td><td>{f.data.role}</td><td>{formatDate(f.data.appointedOn)}</td><td><Source f={f} /></td></tr>)}</tbody></table>}
      </Section>
      <Section title="Ownership" check={find(snapshot, "ownership")} empty="The registry lists no owner." has={owners.length > 0}>
        {owners.length > 0 && <table className="cells w-full break-words"><thead><tr><th>Owner</th><th>Share</th><th>Source</th></tr></thead><tbody>
          {owners.map((f) => <tr key={f.key} id={f.ref}><td className="w-2/5 font-semibold wrap-anywhere"><Name>{f.data.name}</Name></td><td>{f.data.percentText ?? "Not stated"}</td><td><Source f={f} /></td></tr>)}</tbody></table>}
        {relatives.length > 0 && <><h3 className="mb-1 mt-5">Group companies</h3><table className="cells w-full break-words"><thead><tr><th>Company</th><th>Relation</th><th>Source</th></tr></thead><tbody>
          {relatives.map((f) => <tr key={f.key} id={f.ref}><td className="w-2/5 font-semibold wrap-anywhere"><Name>{f.data.name}</Name></td><td>{capitalize(f.data.relation)}</td><td><Source f={f} /></td></tr>)}</tbody></table></>}
      </Section>
    </>
  );
}
