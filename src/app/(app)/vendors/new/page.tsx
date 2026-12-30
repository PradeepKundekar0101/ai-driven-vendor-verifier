import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { COUNTRIES } from "@/lib/countries";
import { can, requireMember } from "@/lib/session";
import { NewScreening } from "./new-screening";

export const metadata: Metadata = { title: "New screening" };
export default async function Page() {
  if (!can(await requireMember(), "analyst")) redirect("/vendors");
  return <><h1 className="mb-8">New screening</h1><NewScreening countries={COUNTRIES} /></>;
}
