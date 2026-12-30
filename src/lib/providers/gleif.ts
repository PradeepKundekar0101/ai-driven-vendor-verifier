import type { Company, Relative } from "../types";
import { fetchJson, NotFoundError } from "./http";
import type { GroupResult, SearchQuery } from "./types";

const API = "https://api.gleif.org/api/v1/lei-records";
export type GleifRecord = {
  id: string;
  attributes: { entity: {
    legalName: { name: string };
    otherNames?: { name: string; type?: string }[];
    legalAddress: { addressLines: string[]; city: string | null; region?: string | null; country: string; postalCode?: string | null };
    registeredAs: string | null; status: string; creationDate: string | null; jurisdiction?: string | null;
    eventGroups?: { events?: { type?: string; status?: string }[] }[];
  } };
};
const get = <T>(url: string | URL) => fetchJson<T>(url, { headers: { accept: "application/vnd.api+json" } }, { source: "GLEIF" });
const query = (params: Record<string, string>) => `${API}?${new URLSearchParams(params)}`;
export const recordUrl = (lei: string) => `https://search.gleif.org/#/record/${lei}`;

export async function search(q: SearchQuery, limit: number): Promise<GleifRecord[]> {
  const filter: Record<string, string> = q.lei ? { "filter[lei]": q.lei.trim().toUpperCase() }
    : { "filter[entity.legalAddress.country]": q.country, ...(q.registrationNumber ? { "filter[entity.registeredAs]": q.registrationNumber.trim() } : { "filter[fulltext]": q.name }) };
  return (await get<{ data: GleifRecord[] }>(query({ ...filter, "page[size]": String(limit) }))).data;
}
export const byLei = async (lei: string) => (await get<{ data: GleifRecord }>(`${API}/${encodeURIComponent(lei)}`)).data;

export function toCompany({ id, attributes: { entity: e } }: GleifRecord): Company {
  const a = e.legalAddress;
  return {
    name: e.legalName.name, status: e.status === "ACTIVE" ? "active" : e.status === "INACTIVE" ? "dissolved" : "unknown",
    statusText: e.status.charAt(0) + e.status.slice(1).toLowerCase(), registrationNumber: e.registeredAs, lei: id,
    address: [...a.addressLines.map((l) => l.replace(/,\s*$/, "")), a.city, a.postalCode, a.country].filter(Boolean).join(", "),
    incorporatedOn: e.creationDate?.slice(0, 10) ?? null,
    previousNames: (e.otherNames ?? []).filter((n) => n.type === "PREVIOUS_LEGAL_NAME").map((n) => n.name),
  };
}

/** Parents and up to 10 child companies. Null when the company has no LEI, which is common and not an error. */
export async function fetchGroup(company: Pick<Company, "registrationNumber" | "lei">, country: string): Promise<GroupResult | null> {
  let lei = company.lei ?? null;
  if (!lei && company.registrationNumber) {
    const found = await search({ name: "", country, registrationNumber: company.registrationNumber }, 2);
    if (found.length === 1) lei = found[0].id;
  }
  if (!lei) return null;
  // GLEIF answers 404 when a company reported no parent.
  const optional = <T>(load: Promise<T>) => load.catch((e) => { if (e instanceof NotFoundError) return null; throw e; });
  const [direct, ultimate, children] = await Promise.all([
    optional(get<{ data: GleifRecord }>(`${API}/${lei}/direct-parent`)),
    optional(get<{ data: GleifRecord }>(`${API}/${lei}/ultimate-parent`)),
    optional(get<{ data: GleifRecord[] }>(`${API}/${lei}/direct-children?page[size]=10`)),
  ]);
  const relative = (r: GleifRecord, relation: Relative["relation"]): Relative => ({ name: r.attributes.entity.legalName.name, lei: r.id, relation });
  return {
    lei, sourceUrl: recordUrl(lei), raw: { direct, ultimate, children },
    relatives: [
      ...(direct ? [relative(direct.data, "direct parent")] : []),
      ...(ultimate && ultimate.data.id !== direct?.data.id ? [relative(ultimate.data, "ultimate parent")] : []),
      ...(children?.data ?? []).map((c) => relative(c, "child company")),
    ],
  };
}
