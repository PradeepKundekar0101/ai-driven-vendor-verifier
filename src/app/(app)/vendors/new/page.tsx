import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { COUNTRIES } from "@/lib/countries";
import { can, requireMember } from "@/lib/session";
import { NewScreening } from "./new-screening";

export const metadata: Metadata = { title: "New screening" };
export default async function Page() {
  if (!can(await requireMember(), "analyst")) redirect("/vendors");
  return (
    <div className="mx-auto max-w-2xl">
      <h1>New screening</h1>
      <p className="mb-8 mt-2 text-muted">Find the company in its official registry. The full check starts after you pick it.</p>
      <NewScreening countries={COUNTRIES} />
    </div>
  );
}
