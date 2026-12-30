import { slug } from "../matching";
import type { Company, Director, NewsEvent, Owner, Relative, SanctionsMatch } from "../types";
import { SourceError } from "./http";
import type { Candidate, SearchQuery, Section, Sources } from "./types";

/** Ten invented companies for the demo. No real company, person or listing is described here. */
type SampleData = {
  company: Omit<Company, "name" | "registrationNumber"> & Partial<Pick<Company, "name">>;
  directors: Section<Director>;
  owners: Section<Owner>;
  relatives?: Relative[];
  sanctions?: (Omit<SanctionsMatch, "sourceHash" | "lists"> & { id: string })[];
  news?: Omit<NewsEvent, "urls" | "headlines">[];
  newsDown?: boolean;
};
export type Sample = { id: string; name: string; country: string; region?: string; registrationNumber: string; about: string; first: SampleData; later?: Partial<SampleData> };

const people = (...items: [string, string, string?][]): Section<Director> => ({ status: "done", items: items.map(([name, role, appointedOn]) => ({ name, role, appointedOn: appointedOn ?? null })) });
const owned = (...items: [string, number][]): Section<Owner> => ({ status: "done", items: items.map(([name, p]) => ({ name, percentMin: p, percentText: `${p}%` })) });
const none = { status: "not_available" } as const;
const co = (address: string, incorporatedOn: string, over: Partial<SampleData["company"]> = {}): SampleData["company"] =>
  ({ status: "active", statusText: "Active", address, incorporatedOn, previousNames: [], ...over });
const LIST = "Sample sanctions list";

export const SAMPLES: Sample[] = [
  {
    id: "harbour-finch", name: "Harbour & Finchwell Logistics Ltd", country: "GB", registrationNumber: "SAMPLE-GB-01", about: "Clean. A refresh shows a new director and address.",
    first: { company: co("14 Sample Quay, Bristol", "2011-03-09"), directors: people(["Imogen Tarrowby", "Director", "2011-03-09"], ["Callum Prestwyke", "Director", "2018-06-01"]), owners: owned(["Imogen Tarrowby", 60], ["Callum Prestwyke", 40]), relatives: [] },
    later: { company: co("2 Example Dock, Bristol", "2011-03-09"), directors: people(["Imogen Tarrowby", "Director", "2011-03-09"], ["Oyelaran Bankswood", "Director", "2026-12-01"]) },
  },
  {
    id: "calderwyn", name: "Calderwyn Textiles Ltd", country: "GB", registrationNumber: "SAMPLE-GB-02", about: "Dissolved company.",
    first: { company: co("7 Sample Mill Lane, Leeds", "1998-10-20", { status: "dissolved", statusText: "Dissolved", previousNames: ["Calderwyn & Sons Ltd"] }), directors: people(), owners: owned() },
  },
  {
    id: "suryaketu", name: "Suryaketu Komponents Private Limited", country: "IN", registrationNumber: "SAMPLE-IN-01", about: "Low with limited data. A refresh shows insolvency.",
    first: { company: co("Plot 9, Sample Industrial Estate, Pune", "2009-07-14"), directors: people(["सूर्या मेहतानी (Surya Mehtani)", "Managing Director", "2009-07-14"], ["Devika Ranganekar", "Director", "2016-02-11"]), owners: none },
    later: { company: co("Plot 9, Sample Industrial Estate, Pune", "2009-07-14", { status: "insolvent", statusText: "Under insolvency resolution (CIRP)" }) },
  },
  {
    id: "meghavrix", name: "Meghavrix Trading Private Limited", country: "IN", registrationNumber: "SAMPLE-IN-02", about: "Similar name to a listed company. Needs a review.",
    first: {
      company: co("41 Example Road, Chennai", "2014-01-30"), directors: people(["Raghunath Velliappanar", "Director", "2014-01-30"]), owners: none,
      sanctions: [{ id: "S-204", subject: "Meghavrix Trading Private Limited", subjectType: "company", ownerPercent: null, entityName: "Meghavrixx Trading FZE", score: 0.81, reason: "Similar name, no matching ID", result: "possible" }],
    },
  },
  {
    id: "norvantle", name: "Norvantle Instruments Inc", country: "US", region: "DE", registrationNumber: "SAMPLE-US-01", about: "Serious negative news.",
    first: {
      company: co("500 Sample Avenue, Wilmington, DE", "2003-05-05", { statusText: "Good standing" }), directors: people(["Theodora Quillham", "President"], ["Marcus Oberlinde", "Secretary"]), owners: none,
      news: [
        { date: "2026-08-19", publisher: "Sample Daily, Example Business Wire", category: "fraud", stage: "charged", line: "Two former managers were charged with inflating invoices sent to public customers." },
        { date: "2026-02-03", publisher: "Sample Tribune", category: "labour", stage: "reported", line: "Staff at one plant went on strike for three days over shift patterns." },
      ],
    },
  },
  {
    id: "elbquenz", name: "Elbquenz Maschinenbau GmbH", country: "DE", registrationNumber: "SAMPLE-DE-01", about: "A 62% owner has a possible sanctions match.",
    first: {
      company: co("Musterstraße 12, 20095 Hamburg", "2001-11-12"), directors: people(["Annegret Moorkamp-Lüders", "Managing director", "2012-04-01"]),
      owners: owned(["Виктор Лебединцев (Viktor Lebedintsev)", 62], ["Annegret Moorkamp-Lüders", 38]),
      relatives: [{ name: "Elbquenz Holding AG", lei: "SAMPLE-LEI-DE-01", relation: "direct parent" }],
      sanctions: [{ id: "S-118", subject: "Виктор Лебединцев (Viktor Lebedintsev)", subjectType: "owner", ownerPercent: 62, entityName: "LEBEDINTSEV, Viktor", score: 0.88, reason: "Similar name, no matching ID", result: "possible" }],
    },
  },
  {
    id: "tanjong-reeflow", name: "Tanjong Reeflow Supplies Pte. Ltd.", country: "SG", registrationNumber: "SAMPLE-SG-01", about: "Low with limited data. A refresh shows a new possible sanctions match.",
    first: { company: co("10 Example Crescent, #04-01, Singapore 000000", "2016-09-22", { statusText: "Live Company" }), directors: none, owners: none },
    later: { sanctions: [{ id: "S-377", subject: "Tanjong Reeflow Supplies Pte. Ltd.", subjectType: "company", ownerPercent: null, entityName: "Tanjung Reeflow Supply", score: 0.76, reason: "Similar name, no matching ID", result: "possible" }] },
  },
  {
    id: "kitehaven", name: "Kitehaven Foods Pte. Ltd.", country: "SG", registrationNumber: "SAMPLE-SG-02", about: "Registered less than 12 months ago.",
    first: { company: co("88 Sample Street, Singapore 000000", "2026-05-18", { statusText: "Live Company", previousNames: ["风筝港食品 (Kitehaven Shipin)"] }), directors: none, owners: none },
  },
  {
    id: "zarqoon-marlin", name: "Zarqoon Marlin Shipping LLC", country: "AE", registrationNumber: "SAMPLE-AE-01", about: "Confirmed sanctions match by registration number.",
    first: {
      company: co("Office 3, Sample Tower, Dubai", "2012-02-27", { previousNames: ["زرقون مارلين للشحن"] }), directors: people(["Faridoon Al Zarqooni", "Manager"]), owners: none,
      sanctions: [{ id: "S-031", subject: "Zarqoon Marlin Shipping LLC", subjectType: "company", ownerPercent: null, entityName: "ZARQOON MARLIN SHIPPING L.L.C.", score: 0.99, reason: "Same registration number or LEI in the same country", result: "confirmed" }],
      news: [{ date: "2026-10-07", publisher: "Example Maritime News", category: "corruption", stage: "accused", line: "The company was accused of paying port officials to skip cargo checks." }],
    },
  },
  {
    id: "qasrdelta", name: "Qasrdelta General Trading LLC", country: "AE", registrationNumber: "SAMPLE-AE-02", about: "Clean. On a refresh the news source is down.",
    first: { company: co("Warehouse 21, Example Free Zone, Sharjah", "2015-12-01"), directors: people(["Layth Qasrawani", "Manager"]), owners: none, news: [] },
    later: { newsDown: true },
  },
];

export const sampleById = (id: string) => SAMPLES.find((s) => s.id === id);
const appUrl = () => process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3060";
export const sampleData = (sample: Sample, isRefresh: boolean): SampleData => ({ ...sample.first, ...(isRefresh ? sample.later : {}) });

export function searchSamples({ name, country, registrationNumber }: SearchQuery): Candidate[] {
  const words = slug(name);
  return SAMPLES.filter((s) => s.country === country && (registrationNumber ? s.registrationNumber === registrationNumber : words.length >= 3 && slug(s.name).includes(words)))
    .map((s) => ({ name: s.name, registrationNumber: s.registrationNumber, address: s.first.company.address, statusText: s.first.company.statusText, source: "sample", ref: s.id, isSample: true }));
}

/** delayMs makes the progress list readable in a demo. */
export function sampleSources(id: string, isRefresh: boolean, delayMs = 700): Sources {
  const sample = sampleById(id);
  if (!sample) throw new Error(`Unknown sample company ${id}`);
  const data = sampleData(sample, isRefresh);
  const url = (section: string) => `${appUrl()}/samples/${id}${isRefresh ? "?run=refresh" : ""}#${section}`;
  const wait = (factor: number) => new Promise((r) => setTimeout(r, delayMs * factor));
  return {
    async registry() {
      await wait(1);
      return { company: { ...data.company, name: data.company.name ?? sample.name, registrationNumber: sample.registrationNumber }, directors: data.directors, owners: data.owners, source: "Sample registry", sourceUrl: url("registry"), raw: { sample: true }, costUsd: 0 };
    },
    async group() {
      return data.relatives?.length ? { lei: "SAMPLE", relatives: data.relatives, sourceUrl: url("group"), raw: { sample: true } } : null;
    },
    async sanctions() {
      await wait(2);
      return {
        source: LIST, sourceUrl: url("sanctions"), raw: { sample: true }, costUsd: 0, hidden: [],
        matches: (data.sanctions ?? []).map((m) => ({ ...m, id: `${slug(m.subject)}:${m.id}`, lists: [LIST], sourceHash: m.id, sourceUrl: url(m.id) })),
      };
    },
    async news() {
      await wait(3);
      if (data.newsDown) throw new SourceError("The sample news source is down (simulated)");
      return {
        source: "Sample news", sourceUrl: url("news"), raw: { sample: true }, costUsd: 0, model: "sample data",
        events: (data.news ?? []).map((n, i) => ({ ...n, urls: [url(`news-${i + 1}`)], headlines: [n.line] })),
      };
    },
  };
}
