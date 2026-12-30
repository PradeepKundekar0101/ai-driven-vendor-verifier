import { audit } from "@/lib/db";
import { RequestError } from "@/lib/screening";
import { endpoint } from "@/lib/session";
import { userClient } from "@/lib/supabase";

const LINK_SECONDS = 600;

export const GET = endpoint("viewer", async (member, request, id) => {
  const size = new URL(request.url).searchParams.get("size") === "letter" ? "letter" : "a4";
  const supabase = await userClient();
  const { data: report } = await supabase.from("reports").select("file_path, version, vendors(name)").eq("id", id).maybeSingle();
  if (!report) throw new RequestError("Report not found.", 404);
  const { data, error } = await supabase.storage.from("reports").createSignedUrl(`${report.file_path}-${size}.pdf`, LINK_SECONDS);
  if (error) throw error;
  await audit(member.orgId, member.id, "report.downloaded", (report.vendors as unknown as { name: string }).name, { reportId: id, version: report.version, size });
  return Response.redirect(data.signedUrl, 302);
});
