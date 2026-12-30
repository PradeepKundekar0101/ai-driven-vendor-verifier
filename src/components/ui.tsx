import { RISK_STEPS } from "@/lib/report-html";
import { capitalize, formatDateTime } from "@/lib/format";
import type { AlertLevel, RiskLevel } from "@/lib/types";

export function Logo() {
  return (
    <span className="flex items-center gap-2 font-bold">
      <svg viewBox="0 0 32 32" className="size-5" aria-hidden="true"><circle cx="16" cy="16" r="12" fill="none" stroke="#3431a8" strokeWidth="7" /><path d="M24.5 7.5a12 12 0 0 1 0 17" fill="none" stroke="#b9b8e6" strokeWidth="7" /></svg>
      Vendor Screening
    </span>
  );
}

const FILL: Record<string, string> = { low: "bg-low", incomplete: "bg-incomplete", medium: "bg-medium", high: "bg-high", critical: "bg-critical" };
const EDGE: Record<string, string> = { low: "border-low", incomplete: "border-incomplete", medium: "border-medium", high: "border-high", critical: "border-critical" };

/** The five levels in order, so a reader sees where this one sits. */
export function RiskScale({ level, label, rule }: { level: string; label: string; rule: string }) {
  return (
    <div>
      <ol className="flex gap-1" aria-label={`Risk level: ${label}`}>
        {RISK_STEPS.map(([step, name]) => step === level
          ? <li key={step} aria-current="true" className={`flex-[4] px-4 py-3 text-xl font-bold text-white sm:flex-[2] ${FILL[step]}`}>{label}</li>
          : <li key={step} className={`min-w-0 flex-1 border-t-4 pt-2 text-sm text-muted ${EDGE[step]}`}><span className="sr-only sm:not-sr-only">{name}</span></li>)}
      </ol>
      <p className="mt-3 text-lg font-semibold">{rule}</p>
    </div>
  );
}

export function RiskTag({ level, label }: { level: RiskLevel | string | null; label: string | null }) {
  if (!level) return <span className="text-muted">Not rated yet</span>;
  return <span className="inline-flex items-baseline gap-2 font-semibold"><span aria-hidden="true" className={`size-2.5 ${FILL[level]}`} />{label}</span>;
}

export const SampleNote = () => (
  <span className="inline-block whitespace-nowrap rounded-sm border border-dashed border-brand px-1.5 text-xs font-semibold leading-5 text-brand">Sample data</span>
);
export const ExternalLink = ({ href, children }: { href: string | null | undefined; children: React.ReactNode }) =>
  href && /^https?:\/\//.test(href) ? <a href={href} target="_blank" rel="noopener noreferrer" className="link">{children}</a> : <>{children}</>;
/** Names can be Arabic or another script, so the browser picks the direction. */
export const Name = ({ children }: { children: string }) => <bdi dir="auto">{children}</bdi>;

const LEVEL: Record<AlertLevel, string> = { critical: "border-critical", high: "border-high", medium: "border-medium", low: "border-line" };
export function ChangeList({ items }: { items: { id: string; level: AlertLevel; title: string; before: string | null; after: string | null; source_url: string | null; created_at: string }[] }) {
  return (
    <ul className="space-y-4">{items.map((c) => (
      <li key={c.id} className={`border-l-4 pl-4 ${LEVEL[c.level]}`}>
        <p className="font-semibold">{c.title}</p>
        {c.before !== null && <p>Before: <Name>{c.before}</Name></p>}
        {c.after !== null && <p>{c.before === null ? "" : "After: "}<Name>{c.after}</Name></p>}
        <p className="hint">{capitalize(c.level)}, {formatDateTime(c.created_at)}{c.source_url && <>, <ExternalLink href={c.source_url}>source</ExternalLink></>}</p>
      </li>))}</ul>
  );
}
