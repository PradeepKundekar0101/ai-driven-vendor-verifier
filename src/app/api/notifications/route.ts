import { rows } from "@/lib/db";
import { loadAlerts } from "@/lib/alerts";
import { endpoint } from "@/lib/session";

export const GET = endpoint("viewer", async (member) => {
  const { alerts, unread } = await loadAlerts(member.id);
  return Response.json({ unread, notifications: alerts });
});
/** Marks everything as read, for this person only. */
export const POST = endpoint("viewer", async (member) => {
  await rows("update notifications set read_by = array_append(read_by, $2::uuid) where org_id = $1 and not $2::uuid = any(read_by)", [member.orgId, member.id]);
  return Response.json({ ok: true });
});
