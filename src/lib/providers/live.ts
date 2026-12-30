import { createHash } from "node:crypto";
import { sortNews, type Article } from "../ai";
import { classifyMatch, slug } from "../matching";
import { monthsAgo } from "../risk";
import { fetchGroup } from "./gleif";
import { fetchJson, requireKey, SourceError } from "./http";
import { registryById, registryFor } from "./registries";
import type { NewsResult, SanctionsResult, Sources, Subject, VendorIds } from "./types";

const OPENSANCTIONS_USD_PER_NAME = 0.078; // €0.067 in the 30,000 bundle
const DILISENSE_USD_PER_CALL = 0.116; // €0.10
const BATCH = 100;
const COMPANY_WORDS = /\b(ltd|limited|plc|llp|llc|inc|corp|gmbh|ag|se|kg|pte|pvt|holding|holdings|group|company|bank|trust|fund|s\.?a\.?|b\.?v\.?)\b/i;

type OsEntity = { id: string; caption: string; score: number; datasets: string[]; last_change?: string | null; properties: Record<string, string[] | undefined> };

export async function checkSanctions(vendor: VendorIds, subjects: Subject[]): Promise<SanctionsResult> {
  const key = requireKey("OPENSANCTIONS_API_KEY", "OpenSanctions");
  const queries = subjects.map((s) => {
    const properties: Record<string, string[]> = { name: [s.name] };
    if (s.type === "company") {
      properties.jurisdiction = [vendor.country.toLowerCase()];
      if (vendor.registrationNumber) properties.registrationNumber = [vendor.registrationNumber];
      if (vendor.lei) properties.leiCode = [vendor.lei];
      return { schema: "Company", properties };
    }
    return { schema: COMPANY_WORDS.test(s.name) ? "Organization" : "Person", properties };
  });
  const raw: Record<string, { results: OsEntity[] }> = {};
  for (let i = 0; i < queries.length; i += BATCH) {
    const res = await fetchJson<{ responses: Record<string, { results: OsEntity[] }> }>(
      "https://api.opensanctions.org/match/sanctions?threshold=0.5&limit=5",
      { method: "POST", headers: { authorization: `ApiKey ${key}`, "content-type": "application/json" },
        body: JSON.stringify({ queries: Object.fromEntries(queries.slice(i, i + BATCH).map((q, j) => [i + j, q])) }) },
      { source: "OpenSanctions" },
    );
    Object.assign(raw, res.responses);
  }
  const hidden: SanctionsResult["hidden"] = [];
  const matches = subjects.flatMap((subject, i) => {
    // A name without an answer must fail the check, never pass as clean.
    if (!raw[i]?.results) throw new SourceError("OpenSanctions did not answer for every name");
    return raw[i].results.flatMap((entity) => {
      const p = entity.properties;
      const result = classifyMatch(subject.type === "company" ? vendor : null, {
        score: entity.score, countries: [...(p.jurisdiction ?? []), ...(p.country ?? []), ...(p.mainCountry ?? [])],
        registrationNumbers: [...(p.registrationNumber ?? []), ...(p.idNumber ?? []), ...(p.ogrnCode ?? [])], leis: p.leiCode ?? [],
      });
      if (result === "hidden") {
        hidden.push({ subject: subject.name, entity: entity.id, score: entity.score });
        return [];
      }
      return [{
        id: `${slug(subject.name)}:${entity.id}`, subject: subject.name, subjectType: subject.type, ownerPercent: subject.ownerPercent,
        entityName: entity.caption, lists: entity.datasets, score: entity.score, result,
        reason: result === "confirmed" ? "Same registration number or LEI in the same country" : "Similar name, no matching ID",
        sourceHash: createHash("sha256").update(JSON.stringify([entity.id, entity.last_change ?? null, entity.datasets.toSorted()])).digest("hex").slice(0, 16),
        sourceUrl: `https://www.opensanctions.org/entities/${entity.id}/`,
      }];
    });
  });
  return { matches, hidden, raw, source: "OpenSanctions", sourceUrl: "https://www.opensanctions.org/", costUsd: subjects.length * OPENSANCTIONS_USD_PER_NAME };
}

type DiliResponse = { news_exposures: Record<string, { category: string; articles?: { id: string; timestamp: string; headline: string; body?: string; source_link: string }[] }> };
const plain = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

export async function fetchArticles(name: string, now = new Date()): Promise<{ articles: Article[]; raw: unknown }> {
  const key = requireKey("DILISENSE_API_KEY", "dilisense");
  const params = new URLSearchParams({ names: name, start_date: monthsAgo(now, 24), fetch_articles: "true" });
  const raw = await fetchJson<DiliResponse>(`https://api.dilisense.com/v1/media/checkEntity?${params}`, { headers: { "x-api-key": key } }, { source: "dilisense", timeoutMs: 45_000 });
  if (!raw.news_exposures) throw new SourceError("dilisense sent an answer without news categories");
  const byUrl = new Map<string, Article>();
  for (const { category, articles = [] } of Object.values(raw.news_exposures))
    for (const a of articles) {
      // Links end up in the app and the PDF, so only web addresses are accepted.
      if (!/^https?:\/\//.test(a.source_link) || !URL.canParse(a.source_link) || byUrl.has(a.source_link)) continue;
      byUrl.set(a.source_link, {
        id: `A${byUrl.size + 1}`, date: a.timestamp.slice(0, 10), publisher: new URL(a.source_link).hostname.replace(/^www\./, ""),
        headline: plain(a.headline), text: plain(a.body ?? "").slice(0, 1_500), url: a.source_link, sourceCategory: category,
      });
    }
  return { articles: [...byUrl.values()], raw };
}

export function liveSources(vendor: { registrySource: string | null; registryRef: string | null; country: string }): Sources {
  return {
    async registry() {
      if (!vendor.registryRef) {
        // "Not found" is only true when the real registry was searched.
        const { standsInFor } = registryFor(vendor.country);
        if (standsInFor) throw new SourceError(`${standsInFor} is not connected yet`);
        return null;
      }
      const source = registryById(vendor.registrySource ?? "");
      if (!source) throw new SourceError("The registry source of this vendor is not available");
      return source.fetch(vendor.registryRef);
    },
    group: async (company) => (company ? fetchGroup(company, vendor.country) : null),
    sanctions: checkSanctions,
    async news(ids, known): Promise<NewsResult> {
      const { articles, raw } = await fetchArticles(ids.name);
      const { events, costUsd, model } = await sortNews(ids, articles, known);
      return { events, model, raw, source: "dilisense", sourceUrl: "https://dilisense.com/", costUsd: costUsd + DILISENSE_USD_PER_CALL };
    },
  };
}
