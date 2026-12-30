import type { Metadata } from "next";
import Link from "next/link";
import { Name, RiskTag, SampleNote } from "@/components/ui";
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
  const [{ data: vendors, error }, { data: all }] = await Promise.all([query, supabase.from("vendors").select("country")]);
  if (error) throw error;
  const countries = [...new Set((all ?? []).map((v) => v.country as string))].map((c) => [c, countryName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
  const editor = can(member, "analyst");

  if (!all?.length)
    return (
      <>
        <h1>Screen your first vendor</h1>
        <p className="mb-6 mt-3 max-w-prose text-lg">Enter a company name and a country. You get a risk report with a source for every finding, and an alert when something changes later.</p>
        {editor ? <Link href="/vendors/new" className="btn btn-primary">New screening</Link> : <p>An analyst or admin in your organization can start one.</p>}
      </>
    );

  const filters: [string, string, string, string[][]][] = [
    ["risk", "Risk", risk, RISK_STEPS.toReversed().map(([v, l]) => [v, l])], ["country", "Country", country, countries], ["status", "Status", status, Object.entries(STATUSES)],
  ];
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <h1>Vendors</h1>
        {editor && <Link href="/vendors/new" className="btn btn-primary">New screening</Link>}
      </div>
      <form className="mb-6 grid grid-cols-2 items-end gap-3 bg-wash p-4 sm:grid-cols-[2fr_1fr_1fr_1fr_auto]">
        <div className="col-span-2 sm:col-span-1"><label className="label text-sm" htmlFor="q">Name</label><input id="q" name="q" type="search" defaultValue={q} className="input" /></div>
        {filters.map(([key, label, value, options]) => (
          <div key={key}><label className="label text-sm" htmlFor={key}>{label}</label>
            <select id={key} name={key} defaultValue={value} className="input"><option value="">All</option>{options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        ))}
        <button className="btn">Filter</button>
      </form>
      {vendors.length === 0 ? <p className="text-lg">No vendor fits these filters. <Link href="/vendors" className="link">Show all vendors</Link></p> : (
        <table className="cells block w-full sm:table">
          <thead className="sr-only sm:not-sr-only sm:table-header-group"><tr><th className="sm:pl-2">Vendor</th><th>Risk</th><th>To review</th><th>Last checked</th><th>Next check</th></tr></thead>
          <tbody className="block sm:table-row-group">
            {vendors.map((v) => (
              <tr key={v.id} className="grid grid-cols-2 border-b border-line py-2 *:border-0! *:py-1! hover:bg-wash sm:table-row sm:*:border-b! sm:*:py-3!">
                <td className="col-span-2 sm:pl-2"><Link href={`/vendors/${v.id}`} className="font-semibold hover:underline"><Name>{v.name}</Name></Link> {v.is_sample && <SampleNote />}<span className="hint block">{countryName(v.country)}</span></td>
                <td><RiskTag level={v.risk_level} label={v.risk_label} /></td>
                <td className="tabular-nums">{v.open_matches > 0 ? <strong>{v.open_matches} {v.open_matches === 1 ? "match" : "matches"}</strong> : <span className="text-muted">None</span>}</td>
                <td className="whitespace-nowrap"><span className="hint sm:hidden">Checked </span>{v.last_checked_at ? formatDate(v.last_checked_at) : "In progress"}</td>
                <td className="whitespace-nowrap"><span className="hint sm:hidden">Next </span>{v.paused ? "Paused" : v.next_check_at ? formatDate(v.next_check_at) : "After this check"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {vendors.length === LIMIT && <p className="hint mt-4">Showing the newest {LIMIT}. Use the filters to find others.</p>}
    </>
  );
}
