import { countryName } from "./countries";
import { capitalize, formatDate, formatDateTime } from "./format";
import { decisionFor, matchState } from "./matching";
import { CHECK_LABELS, ofKind, type Change, type Check, type Finding, type Risk, type Sentence, type Snapshot } from "./types";

export const STATUS_TEXT: Record<Check["status"], string> = { waiting: "Waiting", running: "Running", done: "Done", not_available: "Not available", failed: "Failed" };
export const statusText = (check: Check) => (check.partial ? "Partly done" : STATUS_TEXT[check.status]);
export const RISK_STEPS = [["low", "Low"], ["incomplete", "Incomplete"], ["medium", "Medium"], ["high", "High"], ["critical", "Critical"]] as const;
export const partialNewsText = (check: Check) =>
  check.unjudged ? "Do not read this as a clean result." : "No negative news was found in the articles that were sent.";
/** Names only the people who were really checked. */
export function noMatchText(checks: Check[], findings: Finding[]): string {
  const has = (name: Check["name"]) => checks.some((c) => c.name === name && c.status === "done");
  const missing = [!has("directors") && "directors", !has("ownership") && "owners"].filter(Boolean);
  const directors = ofKind(findings, "director").length > 0, owners = ofKind(findings, "owner").length > 0;
  const checked = ["the company", has("directors") && directors && "its listed directors", has("ownership") && owners && "its listed owners"].filter((x): x is string => !!x);
  const none = [has("directors") && !directors && "director", has("ownership") && !owners && "owner"].filter(Boolean);
  return `No match was found for ${new Intl.ListFormat("en").format(checked)}.${missing.length ? ` The ${missing.join(" and ")} were not checked, because the registry source did not give them.` : ""}${none.length ? ` The registry lists no ${none.join(" or ")} to check.` : ""}`;
}
export const MATCH_TEXT = { confirmed: "Confirmed", possible: "Possible, needs review", dismissed: "Not a match" } as const;

const esc = (text: unknown) => String(text ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeUrl = (url: string | null | undefined) => (url && /^https?:\/\//.test(url) ? url : null);
const link = (url: string | null | undefined, text: string) => (safeUrl(url) ? `<a href="${esc(url)}">${esc(text)}</a>` : esc(text));
/** dir="auto" lets Arabic names run right to left inside an English page. */
const name = (text: string) => `<bdi dir="auto">${esc(text)}</bdi>`;
const table = (head: string[], body: string[][], widths: number[]) =>
  `<table><colgroup>${widths.map((w) => `<col style="width:${w}%">`).join("")}</colgroup><thead><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;

type Report = { id: string; version: number; createdAt: string; organization: string; risk: Risk; summary: { text: string; refs: string[] }[]; snapshot: Snapshot };

export function reportHtml(r: Report): string {
  const { vendor, checks, findings, decisions, changes } = r.snapshot;
  const check = (n: Check["name"]) => checks.find((c) => c.name === n)!;
  const cite = (refs: string[]) => refs.map((ref) => `<a class="ref" href="#${esc(ref)}">${esc(ref)}</a>`).join(" ");
  const src = (f: Finding) => `<span id="${f.ref}" class="refid">${f.ref}</span> ${link(f.sourceUrl, f.source)}`;
  /** Says why a section is empty. A check that did not run never reads as "nothing found". */
  const state = (c: Check, nothing: string, has: boolean) => {
    if (c.status === "failed") return `<p class="warn">This check did not finish: ${esc(c.error)}.${c.staleFrom ? ` The result below is from ${formatDate(c.staleFrom)}.` : ""}</p>`;
    if (c.status === "not_available") return `<p>Not available from this source.</p>`;
    if (c.partial) return `<p class="warn">${esc(c.partial)}</p>${has ? "" : `<p>${partialNewsText(c)}</p>`}`;
    return has ? "" : `<p>${c.note ? esc(c.note) : nothing}</p>`;
  };

  const company = ofKind(findings, "company")[0];
  const directors = ofKind(findings, "director");
  const owners = ofKind(findings, "owner");
  const relatives = ofKind(findings, "relative");
  const sanctions = ofKind(findings, "sanction");
  const news = ofKind(findings, "news").toSorted((a, b) => b.data.date.localeCompare(a.data.date));

  const details = company
    ? table(["Detail", "Value"], [
        ["Name", name(company.data.name)], ["Status", esc(company.data.statusText)],
        ["Registration number", esc(company.data.registrationNumber ?? "Not available")], ["Registered address", name(company.data.address ?? "Not available")],
        ["Registered on", formatDate(company.data.incorporatedOn)], ["Previous names", company.data.previousNames.length ? company.data.previousNames.map(name).join("<br>") : "None listed"],
        ...(company.data.lei ? [["LEI", esc(company.data.lei)]] : []), ["Source", src(company)],
      ], [30, 70])
    : ofKind(findings, "not_found").map((f) => `<p>No registry record was found for ${name(f.data.searchedName)}. ${src(f)}</p>`).join("");

  const matchBlock = sanctions.map((f) => {
    const decision = decisionFor(f, decisions);
    return `<section class="match"><h3>${name(f.data.subject)}</h3>${table(["", "Vendor side", "Sanctions record"], [
      ["Name", name(f.data.subject), name(f.data.entityName)],
      ["Role or list", f.data.subjectType === "company" ? "The vendor" : f.data.subjectType === "director" ? "Director" : `Owner${f.data.ownerPercent === null ? ", share not stated" : `, at least ${f.data.ownerPercent}%`}`, esc(f.data.lists.join(", "))],
      ["Result", esc(MATCH_TEXT[matchState(f, decisions)]), `${esc(f.data.reason)}. Score ${f.data.score.toFixed(2)}.`],
      ...(decision ? [["Decision", `${esc(decision.userEmail)}, ${formatDateTime(decision.createdAt)}`, esc(decision.note)]] : []),
      ["Source", "", src(f)],
    ], [18, 38, 44])}</section>`;
  }).join("");

  const changeText = (c: Change) => [`<b>${esc(c.title)}</b>`, c.before ? name(c.before) : "None", c.after ? name(c.after) : "None"];

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(vendor.name)}: vendor risk report</title><style>${CSS}</style></head><body>
<header><div class="mark"><i></i>Vendor Screening</div><div class="org">Prepared for ${esc(r.organization)}</div></header>
${vendor.isSample ? `<p class="sample">Sample data. This company is invented and every finding is made up for a demonstration.</p>` : ""}
<h1>${name(vendor.name)}</h1>
<p class="sub">${esc(countryName(vendor.country))}, registration number ${esc(vendor.registrationNumber ?? "not available")}</p>
<div class="scale" role="img" aria-label="Risk level: ${esc(r.risk.label)}">${RISK_STEPS.map(([level, label]) => `<span class="${level}${level === r.risk.level ? " on" : ""}">${level === r.risk.level ? esc(r.risk.label) : label}</span>`).join("")}</div>
<p class="rule">${esc(r.risk.rule)}</p>
<h2>Summary</h2>
<ul class="summary">${r.summary.map((s: Sentence) => `<li>${esc(s.text)}&nbsp;${cite(s.refs)}</li>`).join("")}</ul>
<h2>Checks</h2>
${table(["Check", "Status", "Source", "Fetched"], checks.map((c, i) => [`<span id="C${i + 1}" class="refid">C${i + 1}</span> ${CHECK_LABELS[c.name]}`, `<span class="st ${c.status}">${statusText(c)}</span>${c.staleFrom ? `<br>Showing ${formatDate(c.staleFrom)}` : ""}`, c.source ? link(c.sourceUrl, c.source) : esc(c.error ?? "None"), formatDateTime(c.fetchedAt)]), [30, 20, 26, 24])}

<h2 class="page">Company details</h2>${state(check("registry"), "", true)}${details}
<h2>Directors</h2>${state(check("directors"), "The registry lists no current director.", directors.length > 0)}
${directors.length ? table(["Name", "Role", "Appointed", "Source"], directors.map((f) => [name(f.data.name), esc(f.data.role), formatDate(f.data.appointedOn), src(f)]), [36, 22, 17, 25]) : ""}
<h2>Ownership</h2>${state(check("ownership"), "The registry lists no owner.", owners.length > 0)}
${owners.length ? table(["Owner", "Share", "Source"], owners.map((f) => [name(f.data.name), esc(f.data.percentText ?? "Not stated"), src(f)]), [48, 27, 25]) : ""}
${relatives.length ? `<h3>Group companies</h3>${table(["Company", "Relation", "LEI", "Source"], relatives.map((f) => [name(f.data.name), esc(capitalize(f.data.relation)), esc(f.data.lei), src(f)]), [36, 18, 28, 18])}` : ""}
<h2>Sanctions</h2>${state(check("sanctions"), noMatchText(checks, findings), sanctions.length > 0)}${matchBlock}
<h2>Negative news</h2>${state(check("news"), "No negative news about this company was found in the last 24 months.", news.length > 0)}
${news.length ? table(["Date", "Event", "Category", "Source"], news.map((f) => [formatDate(f.data.date), `${esc(f.data.line)}${f.data.urls.length > 1 ? `<br>${f.data.urls.slice(1).filter(safeUrl).map((u, i) => link(u, `Article ${i + 2}`)).join(", ")}` : ""}`, `${esc(capitalize(f.data.category))}, ${f.data.stage}`, src(f)]), [14, 44, 19, 23]) : ""}
${r.version > 1 ? `<h2>Changes since the last report</h2>${changes === null ? "<p>This version records a match decision. No check was run again.</p>" : changes.length ? table(["Change", "Before", "After"], changes.map(changeText), [32, 34, 34]) : "<p>Nothing changed.</p>"}` : ""}
<h2>Sources and limits</h2>
<ul class="limits">
${checks.filter((c) => c.error).map((c) => `<li>${CHECK_LABELS[c.name]}: ${esc(c.error)}.</li>`).join("")}
<li>Sources used: ${esc([...new Set(checks.map((c) => c.source).filter(Boolean))].join(", ") || "none")}.${findings.some((f) => /OpenSanctions/.test(f.source)) || check("sanctions").source === "OpenSanctions" ? " Sanctions data by OpenSanctions.org." : ""}</li>
<li>A possible match shares a similar name. It is not confirmed until a person reviews it or a registration number is the same.</li>
<li>News can contain allegations that are not proven. Only the headline facts are repeated here, open the source for the article.</li>
<li>This report shows what public and licensed sources stated at the times above. It is not legal advice.</li>
</ul></body></html>`;
}

const CSS = `
* { box-sizing: border-box; }
body { margin: 0; color: #1c1b3a; font: 9.5pt/1.45 "Helvetica Neue", Arial, "Noto Sans", "Noto Sans Arabic", "Noto Sans Devanagari", "Noto Sans CJK SC", "PingFang SC", sans-serif; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
a { color: #3431a8; text-underline-offset: 2px; }
header { display: flex; justify-content: space-between; align-items: center; padding-bottom: 9pt; border-bottom: 1.5pt solid #1c1b3a; }
.mark { font-weight: 700; font-size: 11pt; display: flex; align-items: center; gap: 6pt; }
.mark i { width: 11pt; height: 11pt; border: 3pt solid #3431a8; border-right-color: #b9b8e6; border-radius: 50%; }
.org { color: #55547a; }
.sample { margin: 10pt 0 0; padding: 6pt 9pt; border: 1pt dashed #3431a8; color: #3431a8; font-weight: 600; }
h1 { font-size: 23pt; line-height: 1.15; letter-spacing: -0.4pt; margin: 20pt 0 4pt; }
.sub { margin: 0 0 16pt; color: #55547a; font-size: 10.5pt; }
h2 { font-size: 13pt; margin: 20pt 0 6pt; break-after: avoid; }
h2.page { break-before: page; margin-top: 0; }
h3 { font-size: 10pt; margin: 10pt 0 4pt; break-after: avoid; }
p { margin: 0 0 6pt; }
.scale { display: flex; gap: 2pt; }
.scale span { flex: 1; padding: 5pt 7pt; border-top: 3pt solid #d9d9e6; color: #6b6a8a; font-size: 8.5pt; }
.scale .on { flex: 1.9; color: #fff; font-weight: 700; font-size: 13pt; padding: 7pt 9pt; }
.scale .low { border-color: #1d7044; } .scale .low.on { background: #1d7044; }
.scale .incomplete { border-color: #5b5f73; } .scale .incomplete.on { background: #5b5f73; }
.scale .medium { border-color: #8a5d00; } .scale .medium.on { background: #8a5d00; }
.scale .high { border-color: #b8430a; } .scale .high.on { background: #b8430a; }
.scale .critical { border-color: #a10f35; } .scale .critical.on { background: #a10f35; }
.rule { margin-top: 8pt; font-size: 11pt; font-weight: 600; }
ul { margin: 0; padding-left: 12pt; } li { margin-bottom: 4pt; }
.summary { font-size: 10.5pt; }
.ref, .refid { font-size: 7.5pt; color: #55547a; text-decoration: none; border: .6pt solid #c9c9dc; border-radius: 2pt; padding: 0 2.5pt; white-space: nowrap; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
th { text-align: left; font-weight: 600; color: #55547a; font-size: 8.5pt; }
th, td { padding: 4.5pt 8pt 4.5pt 0; border-bottom: .6pt solid #d9d9e6; vertical-align: top; overflow-wrap: anywhere; }
tr { break-inside: avoid; } thead { display: table-header-group; }
.match { break-inside: avoid; }
.st.failed, .warn { color: #a10f35; font-weight: 600; }
.limits { color: #3c3b5e; }
`;
