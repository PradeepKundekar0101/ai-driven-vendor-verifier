import type { Metadata } from "next";
import Link from "next/link";
import { ChangeList, Name, SampleNote } from "@/components/ui";
import { loadAlerts } from "@/lib/alerts";
import { requireMember } from "@/lib/session";
import { MarkRead } from "./mark-read";

export const metadata: Metadata = { title: "Alerts" };
export default async function Alerts() {
  const { alerts, unread } = await loadAlerts((await requireMember()).id);
  return (
    <>
      <div className="mb-8 flex min-h-10 flex-wrap items-center justify-between gap-4"><h1>Alerts</h1>{unread > 0 && <MarkRead />}</div>
      {alerts.length === 0 && <p className="sheet px-6 py-16 text-center text-muted">No alerts. Vendors are checked again every month, and changes show up here.</p>}
      {alerts.length > 0 && <ul className="sheet divide-y divide-line">{alerts.map((a) => (
        <li key={a.id} className="grid gap-x-10 gap-y-3 p-5 sm:grid-cols-[1fr_2fr] sm:px-6">
          <div><Link href={`/vendors/${a.vendor.id}`} className="font-medium hover:underline"><Name>{a.vendor.name}</Name></Link>
            <p className="mt-1.5 flex flex-wrap items-center gap-2">{!a.read && <span className="inline-flex items-center gap-1.5 text-[0.8125rem] font-medium"><span aria-hidden="true" className="size-1.5 rounded-full bg-ink" />Unread</span>}{a.vendor.is_sample && <SampleNote />}</p></div>
          <ChangeList items={[{ id: a.id, created_at: a.created_at, ...a.change }]} />
        </li>))}</ul>}
    </>
  );
}
