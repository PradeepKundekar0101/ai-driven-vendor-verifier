export const CHECKS = ["registry", "directors", "ownership", "sanctions", "news"] as const;
export type CheckName = (typeof CHECKS)[number];
export const CHECK_LABELS: Record<CheckName, string> = {
  registry: "Company registration",
  directors: "Directors",
  ownership: "Ownership",
  sanctions: "Sanctions",
  news: "Negative news",
};

export type CheckStatus = "waiting" | "running" | "done" | "not_available" | "failed";
export type Check = {
  name: CheckName;
  status: CheckStatus;
  source: string | null;
  sourceUrl: string | null;
  fetchedAt: string | null;
  error?: string | null;
  /** Set when the check failed and older findings are shown instead. */
  staleFrom?: string | null;
  /** Set when a finished check did not cover everything the source has. It says what is missing. */
  partial?: string | null;
  /** Why a finished check has nothing to list, in the words of the source. */
  note?: string | null;
  /** Items that nobody and nothing has judged. More than 0 means the check is not finished. */
  unjudged?: number;
};

export type CompanyStatus = "active" | "dissolved" | "insolvent" | "unknown";
export type Company = {
  name: string;
  status: CompanyStatus;
  statusText: string;
  registrationNumber: string | null;
  address: string | null;
  incorporatedOn: string | null;
  previousNames: string[];
  lei?: string | null;
};
export type Director = { name: string; role: string; appointedOn: string | null };
/** percentMin is the lowest share the source guarantees, so "50% to 75%" is 50. */
export type Owner = { name: string; percentMin: number | null; percentText: string | null };
export type Relative = { name: string; lei: string; relation: "direct parent" | "ultimate parent" | "child company" };

export type SanctionsMatch = {
  subject: string;
  subjectType: "company" | "director" | "owner";
  ownerPercent: number | null;
  entityName: string;
  lists: string[];
  score: number;
  reason: string;
  result: "confirmed" | "possible";
  /** Changes when the source record changes, which reopens a dismissed match. */
  sourceHash: string;
};

export const NEWS_CATEGORIES = [
  "fraud", "corruption", "legal action", "insolvency", "labour", "environment", "data breach", "other",
] as const;
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];
export type NewsEvent = {
  date: string;
  publisher: string;
  category: NewsCategory;
  stage: "reported" | "accused" | "charged" | "convicted";
  line: string;
  urls: string[];
  headlines: string[];
};

type FindingBase = {
  /** Short ID the summary cites, such as F3. */
  ref: string;
  check: CheckName;
  /** Stays the same between runs, so two reports can be compared. */
  key: string;
  title: string;
  source: string;
  sourceUrl: string;
  fetchedAt: string;
};
export type FindingOf<K extends string, D> = FindingBase & { kind: K; data: D };
export type Finding =
  | FindingOf<"company", Company>
  | FindingOf<"not_found", { searchedName: string }>
  | FindingOf<"director", Director>
  | FindingOf<"owner", Owner>
  | FindingOf<"relative", Relative>
  | FindingOf<"sanction", SanctionsMatch>
  | FindingOf<"news", NewsEvent>;
export type FindingKind = Finding["kind"];
export const ofKind = <K extends FindingKind>(findings: Finding[], kind: K) =>
  findings.filter((f): f is Extract<Finding, { kind: K }> => f.kind === kind);

export type Decision = {
  matchKey: string;
  sourceHash: string;
  decision: "confirmed" | "dismissed";
  note: string;
  userEmail: string;
  createdAt: string;
};

export type RiskLevel = "critical" | "high" | "medium" | "incomplete" | "low";
export type Risk = { level: RiskLevel; label: string; rule: string };
export type AlertLevel = "critical" | "high" | "medium" | "low";
export type Change = {
  kind: string;
  level: AlertLevel;
  title: string;
  before: string | null;
  after: string | null;
  sourceUrl: string | null;
};
export type Sentence = { text: string; refs: string[] };

/** Everything a report shows. Saved with the report, so an old version can always be explained. */
export type Snapshot = {
  vendor: { name: string; country: string; registrationNumber: string | null; isSample: boolean };
  checks: Check[];
  findings: Finding[];
  decisions: Decision[];
  changes: Change[] | null;
};
