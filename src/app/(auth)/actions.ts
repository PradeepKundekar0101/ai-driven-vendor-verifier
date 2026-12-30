"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { audit, rows } from "@/lib/db";
import { userClient } from "@/lib/supabase";

export type FormState = { error?: string; done?: string; email?: string };
const Email = z.email("Enter a valid email address.").max(254);
const Password = z.string().min(10, "Use at least 10 characters for the password.").max(72, "Use at most 72 characters for the password.");
const appUrl = () => process.env.NEXT_PUBLIC_APP_URL;

function read<T>(schema: z.ZodType<T>, form: FormData): { data: T; error?: undefined } | { data?: undefined; error: string } {
  const result = schema.safeParse(Object.fromEntries(form));
  return result.success ? { data: result.data } : { error: result.error.issues[0].message };
}

export async function signIn(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "");
  const { data, error } = read(z.object({ email: Email, password: z.string().min(1, "Enter your password.") }), form);
  if (error !== undefined) return { error, email };
  const { data: session, error: refused } = await (await userClient()).auth.signInWithPassword(data);
  if (refused) {
    return { email, error: refused.code === "email_not_confirmed" ? "Open the link in the email we sent you first."
      : refused.code === "invalid_credentials" ? "The email or the password is wrong." : "Sign-in is not possible right now. Try again in a minute." };
  }
  const [member] = await rows<{ org_id: string }>("select org_id from members where user_id = $1 limit 1", [session.user.id]);
  if (member) await audit(member.org_id, session.user.id, "login", null);
  redirect("/vendors");
}

export async function signUp(_: FormState, form: FormData): Promise<FormState> {
  const email = String(form.get("email") ?? "");
  const { data, error } = read(z.object({ organization: z.string().trim().min(2, "Enter your company name.").max(100), email: Email, password: Password }), form);
  if (error !== undefined) return { error, email };
  const { error: refused } = await (await userClient()).auth.signUp({
    email: data.email, password: data.password, options: { data: { organization: data.organization }, emailRedirectTo: `${appUrl()}/auth/confirm` },
  });
  if (refused) return { email, error: refused.code === "over_email_send_rate_limit" ? "Too many emails were sent. Try again in an hour." : "The account could not be created. Try again in a minute." };
  return { done: `We sent a link to ${data.email}. Open it in this browser to finish.` };
}

export async function requestReset(_: FormState, form: FormData): Promise<FormState> {
  const { data, error } = read(z.object({ email: Email }), form);
  if (error !== undefined) return { error };
  await (await userClient()).auth.resetPasswordForEmail(data.email, { redirectTo: `${appUrl()}/auth/confirm?next=reset` });
  // The same answer for every address, so nobody can test who has an account.
  return { done: `If ${data.email} has an account, a link is on its way. Open it in this browser.` };
}

export async function setPassword(_: FormState, form: FormData): Promise<FormState> {
  const { data, error } = read(z.object({ password: Password }), form);
  if (error !== undefined) return { error };
  const { error: refused } = await (await userClient()).auth.updateUser({ password: data.password });
  if (refused) return { error: refused.code === "same_password" ? "Choose a password you have not used here." : "This link has expired. Ask for a new one." };
  redirect("/vendors");
}

export async function signOut() {
  await (await userClient()).auth.signOut({ scope: "local" });
  redirect("/login");
}
