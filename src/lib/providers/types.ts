import type { Company, Director, Finding, NewsEvent, Owner, Relative, SanctionsMatch } from "../types";

export type SearchQuery = { name: string; country: string; region?: string | null; registrationNumber?: string | null; lei?: string | null };
export type Candidate = {
  name: string;
  registrationNumber: string | null;
  address: string | null;
  statusText: string;
  source: string;
  /** What the same source needs to fetch the full record. */
  ref: string;
  lei?: string | null;
  isSample?: boolean;
};

/** One part of a record: found, not offered by the source, or failed. The three are never mixed up. */
export type Section<T> = { status: "done"; items: T[]; note?: string | null } | { status: "not_available" } | { status: "failed"; error: string };
export type RegistryRecord = {
  company: Company;
  directors: Section<Director>;
  owners: Section<Owner>;
  source: string;
  sourceUrl: string;
  raw: unknown;
  costUsd: number;
};
export interface RegistrySource {
  id: string;
  name: string;
  configured(): boolean;
  search(query: SearchQuery): Promise<{ candidates: Candidate[]; costUsd: number }>;
  fetch(ref: string): Promise<RegistryRecord>;
}

export type Subject = { name: string; type: "company" | "director" | "owner"; ownerPercent: number | null };
export type VendorIds = { name: string; country: string; registrationNumber: string | null; lei: string | null };
export type SanctionsResult = {
  matches: (SanctionsMatch & { id: string; sourceUrl: string })[];
  /** Below the limit. Kept in the audit log, never shown in a report. */
  hidden: { subject: string; entity: string; score: number }[];
  source: string; sourceUrl: string; raw: unknown; costUsd: number;
};
export type NewsResult = { partial?: string | null; unjudged?: number; events: NewsEvent[]; source: string; sourceUrl: string; raw: unknown; costUsd: number; model: string };
export type GroupResult = { lei: string; relatives: Relative[]; sourceUrl: string; raw: unknown };

/** One implementation talks to the real services, the other serves the labelled sample companies. */
export interface Sources {
  registry(): Promise<RegistryRecord | null>;
  group(company: Company | null): Promise<GroupResult | null>;
  sanctions(vendor: VendorIds, subjects: Subject[]): Promise<SanctionsResult>;
  news(vendor: VendorIds, known: Extract<Finding, { kind: "news" }>[]): Promise<NewsResult>;
}
