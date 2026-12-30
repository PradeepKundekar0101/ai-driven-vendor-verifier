import Link from "next/link";
import { Logo } from "@/components/ui";
import { unreadCount } from "@/lib/alerts";
import { can, requireMember } from "@/lib/session";
import { signOut } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const member = await requireMember();
  const unread = await unreadCount(member.id);
  return (
    <>
      <a href="#content" className="btn absolute -top-20 left-4 z-10 focus:top-2">Skip to content</a>
      <header className="border-b border-line">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
          <Link href="/vendors" className="mr-auto no-underline sm:mr-4"><Logo /></Link>
          <nav aria-label="Main" className="order-last flex w-full gap-5 font-semibold sm:order-none sm:w-auto sm:grow">
            <Link href="/vendors" className="py-2 hover:underline">Vendors</Link>
            <Link href="/alerts" className="py-2 hover:underline">Alerts{unread > 0 && <span className="ml-1.5 rounded-full bg-critical px-1.5 py-0.5 text-xs font-bold tabular-nums text-white">{unread}<span className="sr-only"> unread</span></span>}</Link>
            {can(member, "analyst") && <Link href="/vendors/new" className="py-2 text-brand hover:underline">New screening</Link>}
          </nav>
          <details className="relative">
            <summary className="max-w-44 truncate py-2">{member.orgName}</summary>
            <div className="absolute right-0 z-10 w-64 space-y-3 rounded-md border border-field bg-white p-4">
              <p className="break-words"><span className="block font-semibold">{member.email}</span><span className="hint capitalize">{member.role}</span></p>
              <form action={signOut}><button className="btn w-full">Sign out</button></form>
            </div>
          </details>
        </div>
      </header>
      <main id="content" className="mx-auto max-w-5xl px-5 py-10">{children}</main>
    </>
  );
}
