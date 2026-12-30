import type { Metadata } from "next";
import Link from "next/link";
import { setPassword } from "../actions";
import { AuthForm } from "../form";

export const metadata: Metadata = { title: "New password" };
export default function Page() {
  return (
    <>
      <h1 className="mb-6">Choose a new password</h1>
      <AuthForm action={setPassword} submit="Save password" fields={[{ name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "At least 10 characters." }]} />
      <p className="mt-6"><Link className="link" href="/forgot">Ask for a new link</Link></p>
    </>
  );
}
