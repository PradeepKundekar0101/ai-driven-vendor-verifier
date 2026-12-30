import { expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ user: null as { id: string; email: string } | null, role: "viewer" }));
vi.mock("@/lib/supabase", () => ({
  userClient: async () => {
    const query = { select: () => query, eq: () => query, limit: () => query, maybeSingle: async () => ({ data: { org_id: "org", role: state.role, organizations: { name: "Org" } } }) };
    return { auth: { getUser: async () => ({ data: { user: state.user } }) }, from: () => query };
  },
}));
import { endpoint } from "@/lib/session";

const call = (role: "viewer" | "analyst" | "admin", params?: Record<string, string>) =>
  endpoint(role, async (_m, _r, id) => Response.json({ id }))(new Request("http://x"), { params: Promise.resolve(params) });

test("an endpoint checks sign-in, role and id, and works on a route without an id", async () => {
  expect((await call("viewer")).status).toBe(401);
  state.user = { id: "u", email: "a@b.test" };
  expect((await call("viewer")).status).toBe(200);
  expect((await call("analyst")).status).toBe(403);
  state.role = "analyst";
  expect((await call("analyst")).status).toBe(200);
  expect((await call("admin")).status).toBe(403);
  expect((await call("analyst", { id: "not-an-id" })).status).toBe(404);
});
