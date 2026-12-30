import type { Company, CompanyStatus, Owner } from "../types";
import { normalizeId } from "../matching";
import { fetchJson, KeyError, NotFoundError, requireKey, SourceError } from "./http";
import * as gleif from "./gleif";
import type { Candidate, RegistryRecord, RegistrySource, SearchQuery, Section } from "./types";

const MAX_CANDIDATES = 5;
const clean = (parts: unknown[]) => parts.filter((p) => p && p !== "na").join(", ") || null;

export function toStatus(text: string | null | undefined): CompanyStatus {
  const t = (text ?? "").toLowerCase();
  // Names of ongoing or finished insolvency come first: "Active - in administration" is not healthy.
  if (/insolv|liquidat|administration|receiver|bankrupt|cirp|voluntary-arrangement|winding/.test(t)) return "insolvent";
  if (/not in good standing|delinquent|suspend/.test(t)) return "unknown";
  if (/not active|dissol|struck|strik|cancel|ceased|inactive|closed|deregister|terminated|revoked|forfeit|amalgam|converted|merged|expired|void/.test(t)) return "dissolved";
  if (/active|live|registered|good standing|open|exists/.test(t)) return "active";
  return "unknown";
}

/** MCA and US state dates are M/D/YYYY. Everything else is already ISO, or is dropped. */
export function toIsoDate(text: string | null | undefined): string | null {
  if (!text) return null;
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(text);
  if (us) return `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`;
  return /^\d{4}-\d{2}-\d{2}/.exec(text)?.[0] ?? null;
}

/** People and owners often sit behind their own endpoint, so one failing must not lose the company. */
async function section<T>(load: () => Promise<T[]>): Promise<Section<T>> {
  try {
    return { status: "done", items: await load() };
  } catch (error) {
    if (error instanceof NotFoundError) return { status: "done", items: [] };
    if (error instanceof SourceError) return { status: "failed", error: error.message };
    throw error;
  }
}

/* ---------- United Kingdom: Companies House ---------- */

type ChAddress = Record<"premises" | "address_line_1" | "address_line_2" | "locality" | "region" | "postal_code" | "country", string | undefined>;
const chAddress = (a?: Partial<ChAddress>) =>
  a ? clean([[a.premises, a.address_line_1].filter(Boolean).join(" "), a.address_line_2, a.locality, a.region, a.postal_code, a.country]) : null;
const PSC_SHARES: [RegExp, number, string][] = [
  [/(ownership-of-shares|share-surplus-assets)-75-to-100-percent/, 75, "75% to 100%"],
  [/(ownership-of-shares|share-surplus-assets)-50-to-75-percent/, 50, "more than 50%, less than 75%"],
  [/(ownership-of-shares|share-surplus-assets)-25-to-50-percent/, 25, "more than 25%, up to 50%"],
];
const flipName = (name: string) => {
  const [, last, first] = /^([^,]+), (.+)$/.exec(name) ?? [];
  // "ACME, LLC" is a company, not a person.
  return first && !/^(inc|llc|l\.l\.c|ltd|limited|corp|co|lp|llp|plc)\b/i.test(first) ? `${first} ${last}`.replace(/^(.+?),? (jr|sr|ii|iii|iv)\b(\.?) (.+)$/i, "$1 $4 $2$3") : name;
};

/** "SEVIER, George Edmund, Mr." The title would weaken the sanctions match, and make an owner and a director look like two people. */
const chOfficerName = (name: string) => flipName(name.replace(/^([^,]+, [^,]+), [^,]+$/, "$1"));

async function ch<T>(path: string): Promise<T> {
  const key = requireKey("COMPANIES_HOUSE_API_KEY", "Companies House");
  return fetchJson<T>(`https://api.company-information.service.gov.uk${path}`,
    { headers: { authorization: `Basic ${Buffer.from(`${key}:`).toString("base64")}` } }, { source: "Companies House" });
}
async function chAll<T extends { resigned_on?: string; ceased_on?: string; ceased?: boolean }>(path: string): Promise<T[]> {
  const items: T[] = [];
  for (let start = 0; ; ) {
    const page = await ch<{ items?: T[]; total_results?: number; active_count?: number }>(`${path}?items_per_page=100&start_index=${start}`);
    items.push(...(page.items ?? []));
    start += page.items?.length ?? 0;
    const current = items.filter((i) => !i.resigned_on && !i.ceased_on && !i.ceased);
    // The rest are people who left. A closed company has an active count of 0, so there every page is read.
    const isComplete = Boolean(page.active_count) && current.length >= page.active_count!;
    if (isComplete || !page.items?.length || start >= (page.total_results ?? 0)) return current;
  }
}
const orNull = (error: unknown) => { if (error instanceof NotFoundError) return null; throw error; };
/** An empty owner list has very different reasons. The registry keeps them in two other places. */
async function chNoOwnerReason(path: string): Promise<string> {
  const [exempt, stated] = await Promise.all([
    ch<{ exemptions?: Record<string, { items?: { exempt_to?: string }[] }> }>(`${path}/exemptions`).catch(orNull),
    ch<{ items?: { statement: string; ceased_on?: string }[] }>(`${path}/persons-with-significant-control-statements`).catch(orNull),
  ]);
  if (Object.values(exempt?.exemptions ?? {}).some((e) => e.items?.some((i) => !i.exempt_to)))
    return "The company does not have to name its owners, because its shares trade on a public market.";
  const statement = stated?.items?.find((i) => !i.ceased_on)?.statement;
  if (!statement) return "The registry lists no owner and gives no reason.";
  return statement.startsWith("no-individual-or-entity")
    ? "The company states that nobody has significant control, which usually means more than 25%."
    : `The company has not named its owners. Its statement to the registry: ${statement.replaceAll("-", " ").replace("psc", "person with significant control")}.`;
}

export const companiesHouse: RegistrySource = {
  id: "companies-house",
  name: "Companies House",
  configured: () => Boolean(process.env.COMPANIES_HOUSE_API_KEY),
  async search({ name, registrationNumber }) {
    type Item = { title: string; company_number: string; company_status?: string; address_snippet?: string };
    const res = await ch<{ items?: Item[] }>(`/search/companies?q=${encodeURIComponent(registrationNumber || name)}&items_per_page=${MAX_CANDIDATES}`);
    return {
      costUsd: 0,
      candidates: (res.items ?? []).map((i) => ({
        name: i.title, registrationNumber: i.company_number, address: i.address_snippet ?? null,
        statusText: i.company_status ?? "unknown", source: this.id, ref: i.company_number,
      })),
    };
  },
  async fetch(ref) {
    const path = `/company/${encodeURIComponent(ref)}`;
    type Profile = { company_name: string; company_number: string; company_status?: string; date_of_creation?: string; registered_office_address?: Partial<ChAddress>; previous_company_names?: { name: string }[] };
    type Officer = { name: string; officer_role: string; appointed_on?: string; resigned_on?: string };
    type Psc = { name?: string; name_elements?: { forename?: string; middle_name?: string; surname?: string }; ceased_on?: string; ceased?: boolean; natures_of_control?: string[] };
    const [profile, directors, owners] = await Promise.all([
      ch<Profile>(path),
      section(async () => (await chAll<Officer>(`${path}/officers`)).filter((o) => /director|member/.test(o.officer_role))
        .map((o) => ({ name: /corporate/.test(o.officer_role) ? o.name : chOfficerName(o.name), role: o.officer_role.replaceAll("-", " ").replace(/^llp/, "LLP").replace(/^./, (c) => c.toUpperCase()), appointedOn: o.appointed_on ?? null }))),
      chAll<Psc>(`${path}/persons-with-significant-control`).catch((e) => orNull(e) ?? []).then(async (all) => {
        const named = all.filter((p) => p.name);
        const note = named.length ? null : all.length ? "The registry has an owner on record, but protects the name." : await chNoOwnerReason(path);
        return { status: "done" as const, note, items: named.map((p) => {
          const share = PSC_SHARES.find(([pattern]) => p.natures_of_control?.some((n) => pattern.test(n)));
          const { forename, middle_name, surname } = p.name_elements ?? {};
          return { name: surname ? [forename, middle_name, surname].filter(Boolean).join(" ") : p.name!, percentMin: share?.[1] ?? null, percentText: share?.[2] ?? "control without a stated share" };
        }) };
      }).catch((error): Section<Owner> => {
        if (error instanceof SourceError) return { status: "failed", error: error.message };
        throw error;
      }),
    ]);
    const status = profile.company_status ?? "unknown";
    return {
      company: {
        name: profile.company_name, status: toStatus(status), statusText: status.replaceAll("-", " ").replace(/^./, (c) => c.toUpperCase()),
        registrationNumber: profile.company_number, address: chAddress(profile.registered_office_address),
        incorporatedOn: toIsoDate(profile.date_of_creation), previousNames: (profile.previous_company_names ?? []).map((n) => n.name),
      },
      directors, owners, source: this.name, costUsd: 0,
      sourceUrl: `https://find-and-update.company-information.service.gov.uk${path}`,
      raw: { profile, directors, owners },
    };
  },
};

/* ---------- India: FileSure ---------- */

const PAISA_TO_USD = 1 / 100 / 90;
async function filesure<T>(path: string) {
  const key = requireKey("FILESURE_API_KEY", "FileSure");
  const res = await fetchJson<{ data: T; meta?: { priceChargedPaisa?: number } }>(`https://api.filesure.in/v1${path}`,
    { headers: { "x-api-key": key } }, { source: "FileSure" });
  return { data: res.data, costUsd: (res.meta?.priceChargedPaisa ?? 0) * PAISA_TO_USD };
}
type McaAddress = Partial<Record<"addressType" | "streetAddress" | "city" | "state" | "postalCode", string>>;
const mcaAddress = (a?: McaAddress) => (a ? clean([a.streetAddress, a.city, a.state, a.postalCode]) : null);

export const fileSure: RegistrySource = {
  id: "filesure",
  name: "FileSure (MCA)",
  configured: () => Boolean(process.env.FILESURE_API_KEY),
  async search({ name, registrationNumber }) {
    type Item = { cin: string; company: string; companyStatus?: string; registeredAddress?: McaAddress };
    const { data, costUsd } = await filesure<{ candidates: Item[] }>(`/companies/resolve?q=${encodeURIComponent(registrationNumber || name)}&limit=${MAX_CANDIDATES}`);
    return {
      costUsd,
      candidates: data.candidates.map((c) => ({
        name: c.company, registrationNumber: c.cin, address: mcaAddress(c.registeredAddress),
        statusText: c.companyStatus ?? "unknown", source: this.id, ref: c.cin,
      })),
    };
  },
  async fetch(ref) {
    type Data = {
      cin: string; company: string; nameHistory?: (string | { name?: string; company?: string })[];
      masterData: {
        companyData: { llpStatus?: string; dateOfIncorporation?: string; MCAMDSCompanyAddress?: McaAddress[] };
        directorData?: { FirstName?: string; MiddleName?: string; LastName?: string; dateOfAppointment?: string; MCAUserRole?: { designation?: string; cessationDate?: string; cin?: string }[] }[];
      };
    };
    const { data, costUsd } = await filesure<Data>(`/companies/${encodeURIComponent(ref)}`);
    const info = data.masterData.companyData;
    const statusText = info.llpStatus ?? "unknown";
    return {
      company: {
        name: data.company, status: toStatus(statusText), statusText, registrationNumber: data.cin,
        address: mcaAddress(info.MCAMDSCompanyAddress?.find((a) => a.addressType === "Registered Address") ?? info.MCAMDSCompanyAddress?.[0]),
        incorporatedOn: toIsoDate(info.dateOfIncorporation),
        previousNames: (data.nameHistory ?? []).map((n) => (typeof n === "string" ? n : n.name ?? n.company ?? "")).filter(Boolean),
      },
      directors: data.masterData.directorData
        ? {
            status: "done",
            items: data.masterData.directorData.flatMap((d) => {
              const role = d.MCAUserRole?.find((r) => !r.cin || r.cin === data.cin) ?? d.MCAUserRole?.[0];
              if (role?.cessationDate) return [];
              return [{ name: [d.FirstName, d.MiddleName, d.LastName].filter(Boolean).join(" "), role: role?.designation || "Director", appointedOn: toIsoDate(d.dateOfAppointment) }];
            }),
          }
        : { status: "failed", error: "FileSure left out the director list" },
      owners: { status: "not_available" },
      source: this.name, costUsd, raw: data,
      sourceUrl: "https://www.mca.gov.in/content/mca/global/en/mca/master-data/MDS.html",
    };
  },
};

/* ---------- Singapore: ACRA open data ---------- */

// One data.gov.sg dataset per first letter of the company name.
const ACRA_DATASETS: Record<string, string> = {
  A: "d_8575e84912df3c28995b8e6e0e05205a", B: "d_3a3807c023c61ddfba947dc069eb53f2", C: "d_c0650f23e94c42e7a20921f4c5b75c24",
  D: "d_acbc938ec77af18f94cecc4a7c9ec720", E: "d_124a9bd407c7a25f8335b93b86e50fdd", F: "d_4526d47d6714d3b052eed4a30b8b1ed6",
  G: "d_b58303c68e9cf0d2ae93b73ffdbfbfa1", H: "d_fa2ed456cf2b8597bb7e064b08fc3c7c", I: "d_85518d970b8178975850457f60f1e738",
  J: "d_478f45a9c541cbe679ca55d1cd2b970b", K: "d_5573b0db0575db32190a2ad27919a7aa", L: "d_a2141adf93ec2a3c2ec2837b78d6d46e",
  M: "d_9af9317c646a1c881bb5591c91817cc6", N: "d_67e99e6eabc4aad9b5d48663b579746a", O: "d_5c4ef48b025fdfbc80056401f06e3df9",
  P: "d_181005ca270b45408b4cdfc954980ca2", Q: "d_4130f1d9d365d9f1633536e959f62bb7", R: "d_2b8c54b2a490d2fa36b925289e5d9572",
  S: "d_df7d2d661c0c11a7c367c9ee4bf896c1", T: "d_72f37e5c5d192951ddc5513c2b134482", U: "d_0cc5f52a1f298b916f317800251057f3",
  V: "d_e97e8e7fc55b85a38babf66b0fa46b73", W: "d_af2042c77ffaf0db5d75561ce9ef5688", X: "d_1cd970d8351b42be4a308d628a6dd9d3",
  Y: "d_31af23fdb79119ed185c256f03cb5773", Z: "d_4e3db8955fdcda6f9944097bef3d2724", OTHER: "d_300ddc8da4e8f7bdc1bfc62d0d99e2e7",
};
type AcraRow = Record<string, string | null> & { uen: string; entity_name: string };
const acraAddress = (r: AcraRow) => {
  const unit = [r.level_no, r.unit_no].every((v) => v && v !== "na") ? `#${r.level_no}-${r.unit_no}` : null;
  const street = [r.block, r.street_name].filter((v) => v && v !== "na").join(" ");
  return clean([street, unit, r.building_name, r.other_address_line1, r.other_address_line2, r.postal_code && r.postal_code !== "na" ? `Singapore ${r.postal_code}` : null]);
};
// shortcut: live API with a public rate limit, import the 27 files into Postgres when volume grows.
async function acra(letter: string, params: Record<string, string>): Promise<AcraRow[]> {
  const url = new URL("https://data.gov.sg/api/action/datastore_search");
  url.search = new URLSearchParams({ resource_id: ACRA_DATASETS[letter], limit: String(MAX_CANDIDATES), ...params }).toString();
  const res = await fetchJson<{ success: boolean; result?: { records: AcraRow[] } }>(url, {}, { source: "ACRA open data", waitMs: 3_000 });
  if (!res.success || !res.result) throw new SourceError("ACRA open data refused the request");
  return res.result.records;
}

export const acraOpenData: RegistrySource = {
  id: "acra",
  name: "ACRA open data",
  configured: () => true,
  async search({ name, registrationNumber }) {
    const first = name.trim().toUpperCase()[0];
    const letter = first in ACRA_DATASETS ? first : "OTHER";
    const rows = await acra(letter, registrationNumber
      ? { filters: JSON.stringify({ uen: registrationNumber.trim().toUpperCase() }) }
      : { q: JSON.stringify({ entity_name: name }) });
    return {
      costUsd: 0,
      candidates: rows.map((r) => ({
        name: r.entity_name, registrationNumber: r.uen, address: acraAddress(r),
        statusText: r.entity_status_description ?? "unknown", source: this.id, ref: `${letter}:${r.uen}`,
      })),
    };
  },
  async fetch(ref) {
    const [letter, uen] = ref.split(":");
    const [row] = await acra(letter, { filters: JSON.stringify({ uen }) });
    if (!row) throw new NotFoundError("ACRA open data no longer lists this company");
    const statusText = row.entity_status_description ?? "unknown";
    return {
      company: {
        name: row.entity_name, status: toStatus(statusText), statusText, registrationNumber: row.uen, address: acraAddress(row),
        incorporatedOn: toIsoDate(row.registration_incorporation_date),
        previousNames: Array.from({ length: 15 }, (_, i) => row[`former_entity_name${i + 1}`]).filter((n): n is string => Boolean(n) && n !== "na"),
      },
      directors: { status: "not_available" }, owners: { status: "not_available" },
      source: this.name, costUsd: 0, raw: row, sourceUrl: `https://data.gov.sg/datasets/${ACRA_DATASETS[letter]}/view`,
    };
  },
};

/* ---------- Germany: handelsregister.ai ---------- */

const EUR_TO_USD = 1.16;
const HR_USD_PER_CREDIT = 0.01 * EUR_TO_USD; // €0.10 for a 10-credit company, from the PRD
type HrOrg = {
  entity_id: string; name: string; status?: string | null; registration_date?: string | null;
  registration?: { court?: string; register_type?: string; register_number?: string };
  address?: { street?: string; house_number?: string; postal_code?: string; city?: string } | null;
  meta?: Record<string, unknown>;
};
type HrPerson = { name?: string; first_name?: string; last_name?: string; entity_name?: string; start_date?: string | null; role?: { label?: string; en?: { long?: string } }; label?: string };
const hrNumber = (o: HrOrg) => (o.registration ? [o.registration.court, o.registration.register_type, o.registration.register_number].filter(Boolean).join(" ") : null);
const hrAddress = (o: HrOrg) => (o.address ? clean([[o.address.street, o.address.house_number].filter(Boolean).join(" "), [o.address.postal_code, o.address.city].filter(Boolean).join(" ")]) : null);
const hrName = (p: HrPerson) => p.name ?? p.entity_name ?? [p.first_name, p.last_name].filter(Boolean).join(" ");
const hrCost = (o: { meta?: Record<string, unknown> }) =>
  (Object.entries(o.meta ?? {}).find(([k, v]) => /cost|charged/.test(k) && typeof v === "number")?.[1] as number | undefined ?? 0) * HR_USD_PER_CREDIT;
async function hr<T>(path: string, params: [string, string][]): Promise<T> {
  const key = requireKey("HANDELSREGISTER_API_KEY", "handelsregister.ai");
  return fetchJson<T>(`https://handelsregister.ai/api/v1/${path}?${new URLSearchParams(params)}`, { headers: { "x-api-key": key } },
    { source: "handelsregister.ai", timeoutMs: 45_000 });
}

export const handelsregister: RegistrySource = {
  id: "handelsregister",
  name: "handelsregister.ai",
  configured: () => Boolean(process.env.HANDELSREGISTER_API_KEY),
  async search({ name }) {
    const res = await hr<{ results: HrOrg[]; meta?: Record<string, unknown> }>("search-organizations", [["q", name], ["limit", String(MAX_CANDIDATES)]]);
    return {
      costUsd: hrCost(res),
      candidates: res.results.map((o) => ({
        name: o.name, registrationNumber: hrNumber(o), address: hrAddress(o), statusText: o.status ?? "shown after the check", source: this.id, ref: o.entity_id,
      })),
    };
  },
  async fetch(ref) {
    type Full = HrOrg & {
      related_persons?: { current?: HrPerson[] } | null;
      shareholders?: { entries?: { shareholder: HrPerson; contribution_ratio?: number | null }[] } | null;
    };
    const org = await hr<Full>("fetch-organization", [["q", ref], ["feature", "related_persons"], ["feature", "shareholders"]]);
    const statusText = org.status ?? "unknown";
    const MANAGES = /managing|board|director|partner|owner|liquidator/i;
    return {
      company: {
        name: org.name, status: toStatus(statusText), statusText, registrationNumber: hrNumber(org), address: hrAddress(org),
        incorporatedOn: toIsoDate(org.registration_date), previousNames: [],
      },
      directors: org.related_persons
        ? {
            status: "done",
            items: (org.related_persons.current ?? [])
              .map((p) => ({ name: hrName(p), role: p.role?.en?.long ?? p.role?.label ?? p.label ?? "Representative", appointedOn: toIsoDate(p.start_date), label: p.role?.label ?? p.label ?? "" }))
              .filter((p) => p.name && (!p.label || MANAGES.test(p.label)))
              .map(({ label: _, ...p }) => p),
          }
        : { status: "not_available" },
      // The register has no shareholder list for an AG, so an empty answer means "not available", not "no owners".
      owners: org.shareholders?.entries?.length
        ? {
            status: "done",
            items: org.shareholders.entries.map(({ shareholder, contribution_ratio: ratio }) => {
              const percent = ratio == null ? null : Math.round(ratio * 10_000) / 100;
              return { name: hrName(shareholder), percentMin: percent, percentText: percent === null ? null : `${percent}%` };
            }),
          }
        : { status: "not_available" },
      source: this.name, costUsd: hrCost(org), raw: org, sourceUrl: "https://www.handelsregister.de/rp_web/normalesuche.xhtml",
    };
  },
};

/* ---------- United States: OpenSOSData ---------- */

type SosEntity = Partial<Record<"entityName" | "entityId" | "status" | "formationDate" | "principalAddress" | "principalCity" | "principalState" | "principalZip", string>> & { officers?: { name: string; title?: string }[] | null; relatedResults?: { entityName: string; entityId?: string; status?: string; state?: string }[] | null };
const SOS_MAX_AGE_MS = 7 * 24 * 3_600_000;
/** Saved answers are free, live ones are billed. A miss goes live by itself. */
async function sosLookup(name: string, state: string, cache: "cache_first" | "live_only" = "cache_first") {
  const key = requireKey("OPENSOSDATA_API_KEY", "OpenSOSData");
  // The provider asks for a 300 second timeout: half of its live state lookups take about a minute.
  // One attempt, because a second one would be billed again.
  const res = await fetchJson<{ success: boolean; data?: SosEntity; cost?: number; dataAsOf?: string }>("https://api.opensosdata.com/v1/lookup",
    { method: "POST", headers: { "content-type": "application/json", "x-api-key": key }, body: JSON.stringify({ entity_name: name, state, cache_preference: cache }) },
    { source: "OpenSOSData", timeoutMs: 300_000, attempts: 1 });
  return { entity: res.success && res.data?.entityName ? res.data : null, costUsd: res.cost ?? 0, isOld: res.dataAsOf ? Date.now() - Date.parse(res.dataAsOf) > SOS_MAX_AGE_MS : false };
}
/** Some states put the whole address in the first line. */
const sosAddress = (e: SosEntity) => e.principalCity && e.principalAddress?.toLowerCase().includes(`, ${e.principalCity.toLowerCase()}`) ? e.principalAddress : clean([e.principalAddress, e.principalCity, [e.principalState, e.principalZip].filter(Boolean).join(" ")]);
const NO_STATUS = "Status not given by the state";

export const openSosData: RegistrySource = {
  id: "opensosdata",
  name: "OpenSOSData",
  configured: () => Boolean(process.env.OPENSOSDATA_API_KEY),
  async search({ name, region }) {
    if (!region) throw new SourceError("Choose a US state. Each state has its own registry.");
    const { entity, costUsd } = await sosLookup(name, region).catch((error) => {
      if (error instanceof NotFoundError) return { entity: null, costUsd: 0 };
      throw error;
    });
    const others = (entity?.relatedResults ?? []).filter((r) => r.entityName && r.entityId && r.entityId !== entity!.entityId);
    return {
      costUsd,
      candidates: entity ? [{
        name: entity.entityName!, registrationNumber: entity.entityId ?? null, address: sosAddress(entity),
        statusText: entity.status || NO_STATUS, source: this.id, ref: JSON.stringify([region, entity.entityName, entity.entityId ?? null]),
      }, ...others.slice(0, MAX_CANDIDATES - 1).map((r) => ({
        name: r.entityName, registrationNumber: r.entityId!, address: null, statusText: r.status || NO_STATUS, source: this.id,
        ref: JSON.stringify([region, r.entityName, r.entityId]),
      }))] : [],
    };
  },
  async fetch(ref) {
    const [state, name, id] = JSON.parse(ref) as [string, string, string | null];
    const saved = await sosLookup(name, state);
    const { entity, costUsd } = saved.isOld ? await sosLookup(name, state, "live_only") : saved;
    if (!entity) throw new NotFoundError("The state registry no longer lists this company");
    // A lookup is by name only, so make sure it is still the company the user picked.
    if (id && entity.entityId && normalizeId(id) !== normalizeId(entity.entityId)) throw new SourceError("The state registry returned a different company with this name");
    const statusText = entity.status || NO_STATUS;
    return {
      company: {
        name: entity.entityName!, status: toStatus(statusText), statusText, registrationNumber: entity.entityId ?? null,
        address: sosAddress(entity), incorporatedOn: toIsoDate(entity.formationDate), previousNames: [],
      },
      directors: entity.officers?.length
        ? { status: "done", items: entity.officers.map((o) => ({ name: flipName(o.name), role: o.title || "Officer", appointedOn: null })) }
        : { status: "not_available" },
      owners: { status: "not_available" },
      source: `${this.name} (${state})`, costUsd, raw: entity, sourceUrl: "https://opensosdata.com/",
    };
  },
};

/* ---------- UAE and every other country: Didit ---------- */

const DIDIT_LITE_USD = 2;
const DIDIT_SEARCH_USD = 0.5;
async function didit<T>(path: string, body: unknown): Promise<T> {
  const key = requireKey("DIDIT_API_KEY", "Didit");
  return fetchJson<T>(`https://verification.didit.me/v3/kyb/${path}/`,
    { method: "POST", headers: { "content-type": "application/json", "x-api-key": key }, body: JSON.stringify(body) },
    { source: "Didit", timeoutMs: 120_000, attempts: path === "select" ? 1 : 3 });
}
type DiditSearch = { kyb_registry: { search_resolved: boolean; companies: { kyb_response_id: string; name: string; registration_number?: string; status?: string; registered_address?: string }[] } };

export const diditLite: RegistrySource = {
  id: "didit",
  name: "Didit",
  configured: () => Boolean(process.env.DIDIT_API_KEY),
  async search({ name, country, registrationNumber }) {
    const { kyb_registry: found } = await didit<DiditSearch>("search", { country_code: country, name, ...(registrationNumber && { registration_number: registrationNumber }) });
    if (!found.search_resolved) throw new SourceError("Didit is still searching. Try again in a minute.");
    return {
      costUsd: found.companies.length ? DIDIT_SEARCH_USD : 0,
      candidates: found.companies.slice(0, MAX_CANDIDATES).map((c) => ({
        name: c.name, registrationNumber: c.registration_number ?? null, address: c.registered_address ?? null,
        statusText: c.status ?? "unknown", source: this.id, ref: c.kyb_response_id,
      })),
    };
  },
  async fetch(ref) {
    type Select = { kyb_registry: {
      data_resolved: boolean; company_name: string; registry_status?: string; registration_number?: string; registered_address?: string;
      incorporation_date?: string; alternative_names?: string | null; legal_entity_identifier?: string | null;
      officers?: { name: string; designation?: string; role?: string; is_active?: boolean }[]; registry_data?: { section_errors?: Record<string, unknown> };
    } };
    const { kyb_registry: r } = await didit<Select>("select", { kyb_response_id: ref });
    if (!r.data_resolved) throw new SourceError("Didit is still fetching this company from the registry");
    const statusText = r.registry_status ?? "unknown";
    return {
      company: {
        name: r.company_name, status: toStatus(statusText), statusText, registrationNumber: r.registration_number ?? null, address: r.registered_address ?? null,
        incorporatedOn: toIsoDate(r.incorporation_date), previousNames: r.alternative_names ? [r.alternative_names] : [], lei: r.legal_entity_identifier ?? null,
      },
      directors: r.registry_data?.section_errors?.officers
        ? { status: "failed", error: "The registry did not return the officer list" }
        : r.officers?.length
          ? { status: "done", items: r.officers.filter((o) => o.is_active !== false).map((o) => ({ name: o.name, role: o.designation ?? o.role ?? "Officer", appointedOn: null })) }
          : { status: "not_available" },
      owners: { status: "not_available" },
      source: this.name, costUsd: DIDIT_LITE_USD, raw: r, sourceUrl: "https://business.didit.me/",
    };
  },
};

/* ---------- Stand-in while a registry has no API key ---------- */

export const gleifRegistry: RegistrySource = {
  id: "gleif",
  name: "GLEIF",
  configured: () => true,
  async search(query: SearchQuery) {
    const records = await gleif.search(query, MAX_CANDIDATES);
    return { costUsd: 0, candidates: records.map((r): Candidate => {
      const c = gleif.toCompany(r);
      return { name: c.name, registrationNumber: c.registrationNumber, address: c.address, statusText: c.statusText, source: this.id, ref: r.id, lei: r.id };
    }) };
  },
  async fetch(ref): Promise<RegistryRecord> {
    const record = await gleif.byLei(ref);
    return {
      company: gleif.toCompany(record) satisfies Company, directors: { status: "not_available" }, owners: { status: "not_available" },
      source: this.name, costUsd: 0, raw: record, sourceUrl: gleif.recordUrl(ref),
    };
  },
};

const BY_COUNTRY: Record<string, RegistrySource> = { GB: companiesHouse, IN: fileSure, SG: acraOpenData, DE: handelsregister, US: openSosData };
const ALL = [companiesHouse, fileSure, acraOpenData, handelsregister, openSosData, diditLite, gleifRegistry];

/** The country decides the registry. Without its key, GLEIF stands in and the user is told. */
export function registryFor(country: string): { source: RegistrySource; standsInFor: string | null } {
  const official = BY_COUNTRY[country] ?? diditLite;
  return official.configured() ? { source: official, standsInFor: null } : { source: gleifRegistry, standsInFor: official.name };
}
/** Searches the official registry, or GLEIF when that has no key, refuses it or has no lookups left. */
export async function searchRegistry(query: SearchQuery): Promise<{ source: string; candidates: Candidate[]; costUsd: number; standInReason: string | null }> {
  const { source, standsInFor } = registryFor(query.country);
  if (!standsInFor) {
    try {
      return { source: source.name, ...(await source.search(query)), standInReason: null };
    } catch (error) {
      if (!(error instanceof KeyError)) throw error;
      return { source: gleifRegistry.name, ...(await gleifRegistry.search(query)), standInReason: error.message };
    }
  }
  return { source: source.name, ...(await source.search(query)), standInReason: `${standsInFor} is not connected yet` };
}
export const registryById = (id: string) => ALL.find((r) => r.id === id);
