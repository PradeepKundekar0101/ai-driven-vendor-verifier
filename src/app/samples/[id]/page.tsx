import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Name } from "@/components/ui";
import { countryName } from "@/lib/countries";
import { formatDate } from "@/lib/format";
import { sampleById, sampleData } from "@/lib/providers/sample";

export const metadata: Metadata = { title: "Sample source record", robots: { index: false } };

/** The page that source links of sample findings open. It is public, because PDFs link to it. */
export default async function SampleRecord({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ run?: string }> }) {
  const sample = sampleById((await params).id);
  if (!sample) notFound();
  const data = sampleData(sample, (await searchParams).run === "refresh");
  const people = (s: typeof data.directors | typeof data.owners) =>
    s.status !== "done" ? "Not available" : s.items.map((p) => `${p.name}${"role" in p ? `, ${p.role}` : `, ${p.percentText}`}`).join("; ") || "None listed";
  const records: [string, string, string][] = [
    ["registry", "Registry record", `${data.company.name ?? sample.name}. ${data.company.statusText}. ${data.company.address}. Registered on ${formatDate(data.company.incorporatedOn)}. Directors: ${people(data.directors)}. Owners: ${people(data.owners)}.`],
    ...(data.relatives?.length ? [["group", "Group record", data.relatives.map((r) => `${r.name}, ${r.relation}`).join("; ")] as [string, string, string]] : []),
    ...(data.sanctions ?? []).map((s): [string, string, string] => [s.id, `Sanctions record ${s.id}`, `${s.entityName}. ${s.reason}.`]),
    ...(data.news ?? []).map((n, i): [string, string, string] => [`news-${i + 1}`, `News, ${formatDate(n.date)}`, `${n.line} ${n.publisher}.`]),
  ];
  return (
    <main className="mx-auto max-w-2xl px-5 py-12">
      <p className="mb-6 border border-dashed border-brand p-4 font-semibold text-brand">Sample data. This company does not exist, and nothing on this page is real.</p>
      <h1><Name>{sample.name}</Name></h1>
      <p className="mb-8 text-lg text-muted">{countryName(sample.country)}, {sample.registrationNumber}</p>
      {records.map(([id, title, text]) => <section key={id} id={id} className="border-t border-line py-4 target:bg-wash target:px-4"><h2 className="mb-1">{title}</h2><p><Name>{text}</Name></p></section>)}
    </main>
  );
}
