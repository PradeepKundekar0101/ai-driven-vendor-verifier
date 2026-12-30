import { z } from "zod";
import { audit, reportFiles, rows } from "@/lib/db";
import { RequestError } from "@/lib/screening";
import { endpoint } from "@/lib/session";

const Patch = z.object({ paused: z.boolean().optional(), notes: z.string().max(5_000, "Notes can have 5,000 characters.").optional() });

export const PATCH = endpoint("analyst", async (member, request, id) => {
  const { paused = null, notes = null } = Patch.parse(await request.json());
  const [vendor] = await rows<{ name: string }>("update vendors set paused = coalesce($3, paused), notes = coalesce($4, notes) where id = $1 and org_id = $2 returning name", [id, member.orgId, paused, notes]);
  if (!vendor) throw new RequestError("Vendor not found.", 404);
  if (paused !== null) await audit(member.orgId, member.id, paused ? "vendor.paused" : "vendor.resumed", vendor.name, { vendorId: id });
  return Response.json({ ok: true });
});

export const DELETE = endpoint("admin", async (member, _request, id) => {
  const [vendor] = await rows<{ name: string; checking: boolean }>(
    "select name, exists (select 1 from screenings where vendor_id = v.id and status in ('queued', 'running')) as checking from vendors v where id = $1 and org_id = $2", [id, member.orgId]);
  if (!vendor) throw new RequestError("Vendor not found.", 404);
  if (vendor.checking) throw new RequestError("A check is running. Delete the vendor when it is done.", 409);
  const files = await rows<{ file_path: string }>("select file_path from reports where vendor_id = $1", [id]);
  if (files.length) {
    const { error } = await reportFiles().remove(files.flatMap((f) => [`${f.file_path}-a4.pdf`, `${f.file_path}-letter.pdf`]));
    if (error) throw error; // Keep the rows, so the files can still be found and deleted.
  }
  await rows("delete from vendors where id = $1 and org_id = $2", [id, member.orgId]);
  await audit(member.orgId, member.id, "vendor.deleted", vendor.name, { vendorId: id, reports: files.length });
  return Response.json({ ok: true });
});
