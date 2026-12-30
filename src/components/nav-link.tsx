"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const current = path === href || (path.startsWith(`${href}/`) && path !== "/vendors/new");
  return (
    <Link href={href} aria-current={current ? "page" : undefined}
      className="inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-medium text-muted transition-colors hover:text-ink aria-[current]:bg-ground aria-[current]:text-ink">{children}</Link>
  );
}
