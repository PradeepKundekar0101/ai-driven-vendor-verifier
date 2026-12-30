import { z } from "zod";
import { decideMatch } from "@/lib/screening";
import { endpoint } from "@/lib/session";

const Body = z.object({ decision: z.enum(["confirmed", "dismissed"]), note: z.string().trim().min(1, "Write a note that explains the decision.").max(2_000) });

export const POST = endpoint("analyst", async (member, request, id) => {
  const { decision, note } = Body.parse(await request.json());
  return Response.json(await decideMatch(member, id, decision, note));
});
