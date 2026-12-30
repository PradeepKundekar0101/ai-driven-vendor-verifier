import Link from "next/link";
import { NavLink } from "@/components/nav-link";
import { Logo } from "@/components/ui";
import { unreadCount } from "@/lib/alerts";
import { can, requireMember } from "@/lib/session";
import { signOut } from "../(auth)/actions";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const member = await requireMember();
  const unread = await unreadCount(member.id);
  return (
    <>
      <a href="#content" className="btn absolute -top-20 left-4 z-30 focus:top-2">Skip to content</a>
      <header className="relative z-20 border-b border-line bg-white sm:sticky sm:top-0">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 px-5 py-3 sm:px-8">
          <Link href="/vendors" className="mr-auto rounded-lg no-underline sm:mr-2"><Logo /></Link>
          <nav aria-label="Main" className="order-last -mx-3 mt-2 flex w-[calc(100%+1.5rem)] gap-1 sm:order-none sm:mx-0 sm:mt-0 sm:w-auto sm:grow">
            <NavLink href="/vendors">Vendors</NavLink>
            <NavLink href="/alerts">Alerts{unread > 0 && <span className="grid h-5 min-w-5 place-items-center rounded-full bg-ink px-1.5 text-xs font-medium tabular-nums text-white">{unread}<span className="sr-only"> unread</span></span>}</NavLink>
            {can(member, "analyst") && <Link href="/vendors/new" className="btn btn-primary ml-auto">New screening</Link>}
          </nav>
          <details className="group relative">
            <summary className="flex min-h-10 max-w-48 items-center gap-2 rounded-lg text-sm font-medium text-muted transition-colors hover:text-ink">
              <span className="truncate">{member.orgName}</span>
              <svg viewBox="0 0 12 8" className="w-2.5 shrink-0 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m1.5 1.5 4.5 4.5 4.5-4.5" /></svg>
            </summary>
            <div className="absolute right-0 top-12 z-10 w-64 space-y-4 rounded-xl border border-field/60 bg-white p-4">
              <p className="break-words text-sm"><span className="block font-medium">{member.email}</span><span className="hint capitalize">{member.role}</span></p>
              <form action={signOut}><button className="btn w-full">Sign out</button></form>
            </div>
          </details>
        </div>
      </header>
      <main id="content" className="mx-auto max-w-6xl px-5 py-10 sm:px-8 sm:py-12">{children}</main>
    </>
  );
}
