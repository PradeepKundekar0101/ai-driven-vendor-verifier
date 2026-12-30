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
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4"><h1>Alerts</h1>{unread > 0 && <MarkRead />}</div>
      {alerts.length === 0 && <p className="max-w-prose text-lg">No alerts. Vendors are checked again every month, and changes show up here.</p>}
      <ul>{alerts.map((a) => (
        <li key={a.id} className={`grid gap-x-8 gap-y-2 border-t border-line p-4 sm:grid-cols-[1fr_2fr] ${a.read ? "" : "bg-wash"}`}>
          <div><Link href={`/vendors/${a.vendor.id}`} className="font-semibold hover:underline"><Name>{a.vendor.name}</Name></Link>
            <p className="mt-1 space-x-2">{!a.read && <span className="text-sm font-semibold text-critical">Unread</span>}{a.vendor.is_sample && <SampleNote />}</p></div>
          <ChangeList items={[{ id: a.id, created_at: a.created_at, ...a.change }]} />
        </li>))}</ul>
    </>
  );
}
