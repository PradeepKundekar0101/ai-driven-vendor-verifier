import { redirect } from "next/navigation";
import { cache } from "react";
import { z } from "zod";
import { RequestError } from "./screening";
import { userClient } from "./supabase";

export type Role = "admin" | "analyst" | "viewer";
export type Member = { id: string; email: string; orgId: string; orgName: string; role: Role };

export const currentMember = cache(async (): Promise<Member | null> => {
  const supabase = await userClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  // shortcut: the first organization is used, add a switcher when invites exist.
  const { data } = await supabase.from("members").select("org_id, role, organizations(name)").eq("user_id", user.id).limit(1).maybeSingle();
  if (!data) return null;
  return { id: user.id, email: user.email!, orgId: data.org_id, role: data.role, orgName: (data.organizations as unknown as { name: string }).name };
});

export async function requireMember(): Promise<Member> {
  return (await currentMember()) ?? redirect("/login");
}

const RANK: Record<Role, number> = { viewer: 0, analyst: 1, admin: 2 };
export const can = (member: Member, role: Role) => RANK[member.role] >= RANK[role];

type Context = { params: Promise<Record<string, string> | undefined> };
/** Checks sign-in, role and ids for an endpoint, and turns known problems into clear answers. */
export const endpoint = (role: Role, handle: (member: Member, request: Request, id: string) => Promise<Response>) =>
  async (request: Request, context: Context): Promise<Response> => {
    try {
      const member = await currentMember();
      if (!member) throw new RequestError("Sign in first.", 401);
      if (!can(member, role)) throw new RequestError("Your role can only view.", 403);
      const { id = "" } = (await context.params) ?? {}; // Next passes no params to a route without an [id].
      if (id && !z.uuid().safeParse(id).success) throw new RequestError("Not found.", 404);
      return await handle(member, request, id);
    } catch (error) {
      if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError) return Response.json({ error: error.issues[0].message }, { status: 400 });
      if (error instanceof SyntaxError) return Response.json({ error: "The request is not valid JSON." }, { status: 400 });
      console.error(error);
      return Response.json({ error: "Something went wrong. Try again." }, { status: 500 });
    }
  };
