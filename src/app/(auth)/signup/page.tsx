import type { Metadata } from "next";
import Link from "next/link";
import { signUp } from "../actions";
import { AuthForm } from "../form";

export const metadata: Metadata = { title: "Create an account" };
export default function Page() {
  return (
    <>
      <h1 className="mb-6">Create an account</h1>
      <AuthForm action={signUp} submit="Create account" fields={[{ name: "organization", label: "Company name", type: "text", autoComplete: "organization" }, { name: "email", label: "Work email", type: "email", autoComplete: "email" }, { name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "At least 10 characters." }]} />
      <p className="mt-6">Have an account? <Link className="link" href="/login">Sign in</Link></p>
    </>
  );
}
