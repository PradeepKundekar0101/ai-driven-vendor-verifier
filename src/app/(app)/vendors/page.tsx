import type { Metadata } from "next";
import Link from "next/link";
import { Name, riskFill, RiskTag, SampleNote } from "@/components/ui";
import { countryName } from "@/lib/countries";
import { formatDate } from "@/lib/format";
import { RISK_STEPS } from "@/lib/report-html";
import { can, requireMember } from "@/lib/session";
import { userClient } from "@/lib/supabase";

export const metadata: Metadata = { title: "Vendors" };
const LIMIT = 200; // shortcut: no pages yet, add them when an organization passes 200 vendors.
const STATUSES = { review: "Matches to review", active: "Checked monthly", paused: "Paused" };

export default async function Vendors({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const member = await requireMember();
  const params = await searchParams;
  const get = (k: string) => (typeof params[k] === "string" ? (params[k] as string).trim() : "");
  const [q, risk, country, status] = ["q", "risk", "country", "status"].map(get);

  const supabase = await userClient();
  let query = supabase.from("vendors").select("id, name, country, risk_level, risk_label, open_matches, last_checked_at, next_check_at, paused, is_sample").order("created_at", { ascending: false }).limit(LIMIT);
  if (q) query = query.ilike("name", `%${q.replace(/[\\%_]/g, "\\$&")}%`);
  if (risk) query = query.eq("risk_level", risk);
  if (country) query = query.eq("country", country);
  if (status === "review") query = query.gt("open_matches", 0);
  if (status === "active" || status === "paused") query = query.eq("paused", status === "paused");
  const [{ data: vendors, error }, { data: all }] = await Promise.all([query, supabase.from("vendors").select("country, risk_level")]);
  if (error) throw error;
  const countries = [...new Set((all ?? []).map((v) => v.country as string))].map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
  const editor = can(member, "analyst");

  if (!all?.length)
    return (
      <div className="sheet px-6 py-16 text-center sm:py-24">
        <h1>Screen your first vendor</h1>
        <p className="mx-auto mb-8 mt-3 max-w-lg text-muted">Enter a company name and a country. You get a risk report with a source for every finding, and an alert when something changes later.</p>
        {editor ? <Link href="/vendors/new" className="btn btn-primary">New screening</Link> : <p>An analyst or admin in your organization can start one.</p>}
      </div>
    );

  const levels = RISK_STEPS.toReversed().map(([level, label]) => ({ level: level as string, label: label as string, count: all.filter((v) => v.risk_level === level).length }));
  const withRisk = (level: string) => {
    const next = new URLSearchParams(Object.entries({ q, country, status, risk: level }).filter(([, v]) => v));
    return next.size ? `/vendors?${next}` : "/vendors";
  };
  const filters: [string, string, string, string[][]][] = [["country", "Country", country, countries], ["status", "Status", status, Object.entries(STATUSES)]];
  return (
    <>
      <h1 className="mb-8">Vendors</h1>

      <nav aria-label="Filter by risk" className="mb-8">
        <div className="mb-4 flex h-2.5 gap-1" aria-hidden="true">{levels.filter((l) => l.count).map((l) => <span key={l.level} style={{ flexGrow: l.count }} className={`min-w-2 rounded-full transition-opacity ${riskFill(l.level)} ${risk && risk !== l.level ? "opacity-25" : ""}`} />)}</div>
        <ul className="-mx-3 flex flex-wrap gap-1">
          {[{ level: "", label: "All", count: all.length }, ...levels].map((l) => (
            <li key={l.level}><Link href={withRisk(l.level)} aria-current={risk === l.level ? "true" : undefined}
              className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted transition-colors hover:text-ink aria-[current]:bg-white aria-[current]:text-ink">
              {l.level && <span aria-hidden="true" className={`size-2 rounded-full ${riskFill(l.level)}`} />}{l.label} <span className="font-normal tabular-nums">{l.count}</span></Link></li>
          ))}
        </ul>
      </nav>

      <div className="sheet overflow-hidden">
        <form className="grid grid-cols-2 gap-3 border-b border-line p-4 sm:grid-cols-[1fr_12rem_12rem_auto]">
          {risk && <input type="hidden" name="risk" value={risk} />}
          <input name="q" type="search" defaultValue={q} className="input col-span-2 sm:col-span-1" aria-label="Name" placeholder="Search by name" />
          {filters.map(([key, label, value, options]) => (
            <select key={key} name={key} defaultValue={value} className="input" aria-label={label}><option value="">{key === "country" ? "All countries" : "Any status"}</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          ))}
          <button className="btn col-span-2 sm:col-span-1">Apply</button>
        </form>
        {vendors.length === 0 ? <p className="px-6 py-16 text-center text-muted">No vendor fits these filters. <Link href="/vendors" className="link text-ink">Show all vendors</Link></p> : (
          <table className="block w-full sm:table">
            <thead className="sr-only sm:not-sr-only sm:table-header-group"><tr className="*:px-4 *:pb-2 *:pt-4"><th className="sm:pl-6!">Vendor</th><th>Risk</th><th>To review</th><th>Last checked</th><th>Next check</th></tr></thead>
            <tbody className="block sm:table-row-group">
              {vendors.map((v) => (
                <tr key={v.id} className="relative grid grid-cols-2 gap-x-4 gap-y-1.5 border-t border-line p-4 transition-colors hover:bg-ground/70 sm:table-row sm:p-0 sm:*:px-4 sm:*:py-3.5">
                  <td className="col-span-2 sm:pl-6!"><Link href={`/vendors/${v.id}`} className="font-medium after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ink"><Name>{v.name}</Name></Link>
                    <span className="hint flex flex-wrap items-center gap-x-2">{countryName(v.country)}{v.is_sample && <SampleNote />}</span></td>
                  <td><RiskTag level={v.risk_level} label={v.risk_label} /></td>
                  <td className="tabular-nums max-sm:text-right">{v.open_matches > 0 ? <span className="font-medium">{v.open_matches} {v.open_matches === 1 ? "match" : "matches"}</span> : <span className="text-muted max-sm:sr-only">None</span>}</td>
                  <td className="whitespace-nowrap text-sm text-muted"><span className="sm:hidden">Checked </span>{v.last_checked_at ? formatDate(v.last_checked_at) : "In progress"}</td>
                  <td className="whitespace-nowrap text-sm text-muted max-sm:text-right"><span className="sm:hidden">Next </span>{v.paused ? "Paused" : v.next_check_at ? formatDate(v.next_check_at) : "After this check"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {vendors.length === LIMIT && <p className="hint mt-4">Showing the newest {LIMIT}. Use the filters to find others.</p>}
    </>
  );
}
