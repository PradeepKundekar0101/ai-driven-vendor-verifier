import { RISK_STEPS, statusText } from "@/lib/report-html";
import { capitalize, formatDateTime } from "@/lib/format";
import type { AlertLevel, Check, RiskLevel } from "@/lib/types";

export function Logo() {
  return (
    <span className="flex items-center gap-2.5 font-semibold tracking-[-0.01em]">
      <svg viewBox="0 0 32 32" className="size-6" aria-hidden="true"><rect width="32" height="32" rx="8" className="fill-ink" /><path d="m9 16.5 5 5 9.5-11" fill="none" stroke="#fff" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      Vendor Screening
    </span>
  );
}

const FILL: Record<string, string> = { low: "bg-low", incomplete: "bg-incomplete", medium: "bg-medium", high: "bg-high", critical: "bg-critical" };
const TINT: Record<string, string> = { low: "bg-low-tint text-low", incomplete: "bg-incomplete-tint text-incomplete", medium: "bg-medium-tint text-medium", high: "bg-high-tint text-high", critical: "bg-critical-tint text-critical" };
export const riskFill = (level: string) => FILL[level];

/** The answer first, then the reason, then where it sits among the five levels. */
export function Verdict({ level, label, rule }: { level: string; label: string; rule: string }) {
  return (
    <div className={`grid gap-x-10 gap-y-6 p-6 sm:grid-cols-[1fr_auto] sm:items-end sm:p-8 ${TINT[level]}`}>
      <div>
        <p className="text-sm font-medium">Risk level</p>
        <p className="mt-1 text-[2.75rem] font-semibold leading-none tracking-[-0.04em]">{label}</p>
        <p className="mt-4 max-w-xl text-base text-ink">{rule}</p>
      </div>
      <div className="sm:w-64">
      <ol className="flex gap-1.5" aria-label="Risk scale">
        {RISK_STEPS.map(([step, name]) => (
          <li key={step} aria-current={step === level ? "true" : undefined} className={`h-2 flex-1 rounded-full ${step === level ? FILL[step] : "bg-ink/12"}`}><span className="sr-only">{name}</span></li>
        ))}
      </ol>
      <p aria-hidden="true" className="mt-2 flex justify-between text-xs text-soft"><span>{RISK_STEPS[0][1]}</span><span>{RISK_STEPS.at(-1)![1]}</span></p>
      </div>
    </div>
  );
}

export function RiskTag({ level, label }: { level: RiskLevel | string | null; label: string | null }) {
  if (!level) return <span className="text-muted">Not rated yet</span>;
  return <span className={`inline-flex whitespace-nowrap rounded-md px-2 py-0.5 text-[0.8125rem] font-medium ${TINT[level]}`}>{label}</span>;
}

const MARK: Record<string, [string, string]> = {
  done: ["text-ink", "m4.5 8.3 2.4 2.4 4.6-5"], partial: ["text-medium", "M8 4.5v4M8 11.2v.1"], failed: ["text-critical", "m5.5 5.5 5 5m0-5-5 5"],
  not_available: ["text-field", "M5 8h6"], waiting: ["text-field", ""], running: ["text-ink", ""],
};
/** Shape as well as colour, so the state does not depend on seeing colour. */
export function StatusMark({ status }: { status: string }) {
  const [tone, path] = MARK[status];
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className={`size-5 shrink-0 ${tone} ${status === "running" ? "animate-spin" : ""}`}>
      <circle cx="8" cy="8" r="6.75" strokeWidth="1.25" strokeDasharray={status === "running" ? "28 15" : undefined} opacity={status === "running" ? 1 : 0.45} /><path d={path} />
    </svg>
  );
}
export const CheckMark = ({ check }: { check: Check }) => <StatusMark status={statusText(check) === "Partly done" ? "partial" : check.status} />;

export const SampleNote = () => <span className="inline-block whitespace-nowrap rounded-md border border-dashed border-field px-1.5 text-xs font-medium leading-5 text-muted">Sample data</span>;
export const ExternalLink = ({ href, children }: { href: string | null | undefined; children: React.ReactNode }) =>
  href && /^https?:\/\//.test(href) ? <a href={href} target="_blank" rel="noopener noreferrer" className="link">{children}</a> : <>{children}</>;
/** Names can be Arabic or another script, so the browser picks the direction. */
export const Name = ({ children }: { children: string }) => <bdi dir="auto">{children}</bdi>;

/** For a problem the reader must not miss. */
export const Notice = ({ tone = "medium", role, children }: { tone?: "medium" | "critical"; role?: "alert"; children: React.ReactNode }) =>
  <p role={role} className={`rounded-lg px-4 py-3 text-ink ${tone === "critical" ? "bg-critical-tint" : "bg-medium-tint"}`}>{children}</p>;

export function ChangeList({ items }: { items: { id: string; level: AlertLevel; title: string; before: string | null; after: string | null; source_url: string | null; created_at: string }[] }) {
  return (
    <ul className="space-y-6">{items.map((c) => (
      <li key={c.id}>
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1"><span className="font-medium">{c.title}</span>{c.level !== "low" && <RiskTag level={c.level} label={capitalize(c.level)} />}</p>
        {c.before !== null && <p className="text-muted">{c.after === null ? "" : "Before: "}<Name>{c.before}</Name></p>}
        {c.after !== null && <p>{c.before === null ? "" : "Now: "}<Name>{c.after}</Name></p>}
        <p className="hint mt-1">{formatDateTime(c.created_at)}{c.source_url && <>, <ExternalLink href={c.source_url}>source</ExternalLink></>}</p>
      </li>))}</ul>
  );
}
