import { z } from "zod";
import { audit, rows } from "@/lib/db";
import type { Candidate } from "@/lib/providers/types";
import { identityKey, RequestError, startScreening } from "@/lib/screening";
import { endpoint } from "@/lib/session";
import type { SearchQuery } from "./search/route";

/** choice is the place of the picked company in the saved search, or null for "not in this list". */
const Body = z.object({ searchId: z.uuid(), choice: z.int().min(0).nullable() });

export const POST = endpoint("analyst", async (member, request) => {
  const { searchId, choice } = Body.parse(await request.json());
  const [search] = await rows<{ query: SearchQuery; candidates: Candidate[]; cost_usd: number }>(
    "select query, candidates, cost_usd from candidate_searches where id = $1 and org_id = $2", [searchId, member.orgId]);
  const picked = choice === null ? null : search?.candidates[choice];
  if (!search || picked === undefined) throw new RequestError("This search has expired. Search again.", 404);

  const { query } = search;
  const company = {
    name: picked?.name ?? query.name, country: query.country, region: query.region,
    registrationNumber: picked ? picked.registrationNumber : query.registrationNumber, lei: picked?.lei ?? query.lei?.toUpperCase() ?? null,
  };
  const [created] = await rows<{ id: string }>(
    `insert into vendors (org_id, name, country, region, registration_number, website, lei, registry_source, registry_ref, identity_key, is_sample, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) on conflict (org_id, identity_key) do nothing returning id`,
    [member.orgId, company.name, company.country, company.region, company.registrationNumber, query.website, company.lei,
      // A source without a ref means: the official registry was never searched, so "no record" would be untrue.
      picked?.source ?? (query.registryNotSearched ? "gleif" : null), picked?.ref ?? null, identityKey(company), picked?.isSample ?? false, member.id]);
  if (!created) {
    const [existing] = await rows<{ id: string }>("select id from vendors where org_id = $1 and identity_key = $2", [member.orgId, identityKey(company)]);
    return Response.json({ vendorId: existing.id, existing: true });
  }
  const { id } = await startScreening(created.id, "new", search.cost_usd);
  await audit(member.orgId, member.id, "screening.started", company.name, { vendorId: created.id, screeningId: id });
  return Response.json({ vendorId: created.id, screeningId: id, existing: false }, { status: 201 });
});
