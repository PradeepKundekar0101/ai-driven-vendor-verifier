import type { Metadata } from "next";
import Link from "next/link";
import { signIn } from "../actions";
import { AuthForm } from "../form";

export const metadata: Metadata = { title: "Sign in" };
export default async function Page({ searchParams }: { searchParams: Promise<{ link?: string }> }) {
  const { link } = await searchParams;
  return (
    <>
      <h1 className="mb-6">Sign in</h1>
      {link === "expired" && <p role="alert" className="mb-4 border-l-4 border-medium pl-4">This link has expired, or it was opened in another browser. If your email is confirmed, sign in below.</p>}
      <AuthForm action={signIn} submit="Sign in" fields={[{ name: "email", label: "Work email", type: "email", autoComplete: "email" }, { name: "password", label: "Password", type: "password", autoComplete: "current-password" }]} />
      <p className="mt-6 flex justify-between"><Link className="link" href="/signup">Create an account</Link><Link className="link" href="/forgot">Forgot password?</Link></p>
    </>
  );
}
