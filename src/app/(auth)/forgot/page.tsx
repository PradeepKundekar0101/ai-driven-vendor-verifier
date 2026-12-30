import type { Metadata } from "next";
import Link from "next/link";
import { requestReset } from "../actions";
import { AuthForm } from "../form";

export const metadata: Metadata = { title: "Reset password" };
export default function Page() {
  return (
    <>
      <h1 className="mb-6">Reset your password</h1>
      <AuthForm action={requestReset} submit="Send reset link" fields={[{ name: "email", label: "Work email", type: "email", autoComplete: "email" }]} />
      <p className="mt-6"><Link className="link" href="/login">Back to sign in</Link></p>
    </>
  );
}
