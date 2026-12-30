import { RequestError } from "@/lib/screening";
import { endpoint } from "@/lib/session";
import { userClient } from "@/lib/supabase";

export const GET = endpoint("viewer", async (_member, _request, id) => {
  const { data } = await (await userClient()).from("screenings").select("id, vendor_id, status, note, check_results(check_name, status, error)").eq("id", id).maybeSingle();
  if (!data) throw new RequestError("Screening not found.", 404);
  return Response.json(data);
});
