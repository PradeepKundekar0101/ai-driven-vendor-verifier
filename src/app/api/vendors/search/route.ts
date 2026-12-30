import { z } from "zod";
import { isCountry, US_STATES } from "@/lib/countries";
import { rows } from "@/lib/db";
import { SourceError } from "@/lib/providers/http";
import { registryFor, searchRegistry } from "@/lib/providers/registries";
import { searchSamples } from "@/lib/providers/sample";
import { RequestError } from "@/lib/screening";
import { endpoint } from "@/lib/session";

const SEARCHES_PER_HOUR = 60;
const optional = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const Query = z.object({
  name: z.string().trim().min(2, "Enter the company name.").max(200),
  country: z.string().refine(isCountry, "Choose a country."),
  region: optional(2),
  registrationNumber: optional(50),
  website: optional(200),
  lei: optional(20),
}).refine((q) => q.country !== "US" || (q.region && q.region in US_STATES), "Choose a US state. Each state has its own registry.")
  .refine((q) => !q.lei || /^[A-Z0-9]{20}$/i.test(q.lei), "An LEI has 20 letters and digits.")
  .transform((q) => ({ ...q, region: q.country === "US" ? q.region : null }));
export type SearchQuery = z.infer<typeof Query> & { registryNotSearched?: boolean };

export const POST = endpoint("analyst", async (member, request) => {
  const query = Query.parse(await request.json());
  const [{ count }] = await rows<{ count: number }>("select count(*)::int as count from candidate_searches where org_id = $1 and created_at > now() - interval '1 hour'", [member.orgId]);
  if (count >= SEARCHES_PER_HOUR) throw new RequestError("You reached the limit of 60 searches an hour. Try again later.", 429);

  const samples = searchSamples(query);
  let found: Awaited<ReturnType<typeof searchRegistry>> = { source: registryFor(query.country).source.name, candidates: [], costUsd: 0, standInReason: null };
  let problem: string | null = null;
  try {
    found = await searchRegistry(query);
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    problem = error.message;
    if (!samples.length) throw new RequestError(`${problem}. Try again in a minute.`, 502);
  }
  const candidates = [...samples, ...found.candidates].slice(0, 5);
  const [{ id }] = await rows<{ id: string }>("insert into candidate_searches (org_id, query, candidates, cost_usd) values ($1, $2, $3, $4) returning id",
    [member.orgId, JSON.stringify({ ...query, registryNotSearched: Boolean(problem || found.standInReason) }), JSON.stringify(candidates), found.costUsd]);
  return Response.json({
    searchId: id, source: found.source, problem,
    notice: found.standInReason ? `${found.standInReason}, so these results come from GLEIF. It lists only companies with an LEI, and it has no directors or owners.` : null,
    candidates: candidates.map(({ ref: _, ...c }) => c),
  });
});
