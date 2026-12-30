import { audit, rows } from "@/lib/db";
import { RequestError, startScreening } from "@/lib/screening";
import { endpoint } from "@/lib/session";

export const POST = endpoint("analyst", async (member, _request, id) => {
  const [vendor] = await rows<{ name: string }>("select name from vendors where id = $1 and org_id = $2", [id, member.orgId]);
  if (!vendor) throw new RequestError("Vendor not found.", 404);
  const screening = await startScreening(id, "refresh");
  if (screening.started) await audit(member.orgId, member.id, "refresh.started", vendor.name, { vendorId: id, screeningId: screening.id });
  return Response.json({ screeningId: screening.id, started: screening.started }, { status: 202 });
});
