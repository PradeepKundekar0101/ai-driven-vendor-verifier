# PRD: AI-Driven Vendor Screening System

 · 

A user enters a vendor’s name and country, and gets a sourced PDF risk report within 2 minutes. The report is saved in a dashboard, checked again every month, and the user is alerted when something changes.

## Problem, users and goals

Checking a vendor by hand means searching many registries, sanctions lists and news sites, then writing up the result. It is slow, two people get different answers, and nobody checks again after the vendor is approved.

| User | What they need |
| --- | --- |
| Procurement or finance analyst | Screen a vendor quickly and share a clear PDF |
| Compliance manager | See the evidence, decide on possible matches, keep an audit trail |
| Account admin | Manage team members, billing and settings |
| Platform operator (internal) | Watch source health, API spend and failed jobs |

Targets below are proposed and need the client’s agreement:

| Goal | Target |
| --- | --- |
| Report speed | 95% of reports ready in under 2 minutes |
| Evidence | 100% of findings link to a source record |
| Sanctions recall | 100% of sanctioned companies in the test set are shown as a confirmed or possible match |
| Wrong matches | Under 5% of confirmed matches in the test set are the wrong company |
| Monthly refresh | 99% of active vendors refreshed each cycle without manual work |

## Product assumptions

The client has not confirmed these yet. The rest of this PRD is built on them, so a changed answer changes the sections named in the last column.

| Topic | Assumption | Why | Affects |
| --- | --- | --- | --- |
| Checks | Sanctions, registration, ownership, directors and negative news. Legal trouble is covered by insolvency status and news. No financial scores or direct court searches. | These answer “is this vendor real, and is it safe?” Financial and court data is costly and differs by country. | Features, report |
| Countries | Any country can be entered. The UK, US, Germany, India, UAE and Singapore are tested, and vendors are split evenly across them. | Sanctions and news work globally. Registry detail differs by country, so the report shows what was not available. | Data sources, tests |
| API accounts | None exist. The prototype uses trial accounts. For launch, the client opens and owns every account. | The licences and costs must sit with the business that sells the reports. | Data sources, launch |
| Budget | Under $800 per month for data and AI, without hosting, tax or paid ownership checks | Based on the volume below and current prices | Data sources |
| Volume | 200 new vendors and 500 refreshes per month, so 700 screenings. The design must handle 10 times this. | A sensible starting load for a new platform | Limits, architecture |
| Sample report | None exists. The layout in this PRD is the standard, and the client approves a sample PDF before the report build is final. | Avoids rework on the part clients see most | Report |
| Website | Included: Home, How it works, Pricing, Sample report, Contact, Privacy and Terms, using the client’s drafted content | The post says the content is ready and will be published near launch | Scope |

## Scope

The product covers the full loop: screen, report, store, refresh and alert.

In scope

Company screening by name and country, with optional registration number, website and LEI (the global company ID)

Checks for sanctions, company registration, ownership, directors and negative news

Risk level with reasons, AI summary and PDF report

Client dashboard with report history, monthly refresh and change notifications

Bulk upload by CSV

Team accounts, roles, subscription billing and an internal admin panel

Public marketing site, using the content the client has already drafted

Out of scope

Screening private individuals as the main subject. Directors and owners are checked only because of their link to a vendor.

Automatic approval or rejection of vendors. A person always decides.

Credit scores, site visits and vendor questionnaires

Scraping sites that do not allow it

Native mobile apps. The web app must work on phones.

## How it works

Code collects the facts and sets the risk level. AI sorts the news and writes the summary, and a person decides on unsure matches.

The report is available as soon as the checks finish. Matches still waiting for review are clearly marked in it.

## Features and acceptance criteria

Each feature is done only when every line under it passes.

### 1. Accounts and teams

Users sign up with email or Google, verify their email and can reset their password.

Roles are Admin, Analyst and Viewer. A Viewer can read reports but cannot run a screening or change a match decision.

One organization can never see another’s vendors, reports or files. Automated tests prove this for every table and file path.

### 2. New screening

Name and country are required. Registration number, website and LEI are optional.

The system shows up to 5 candidate companies with address, registration number and status. The user picks one before the full checks run. Only the name search is paid for before this step.

If no candidate fits, the user can continue with “company not found in registry”. The report states this clearly.

If the vendor is already in the account, the user is sent to the existing record.

Progress is shown per check: waiting, running, done or failed.

### 3. Checks

Sanctions, registry, ownership, directors and news run in parallel after the company is confirmed.

Each check retries up to 3 times. If it still fails, the report is marked Partial and names the missing check.

If a source does not provide directors or owners, the check shows “Not available”. A failed check is never shown as “no issues found”.

The raw response, source URL and fetch time are saved for every result, within each provider’s licence terms.

### 4. Match review

Unsure matches appear as Possible match, with vendor details and the source record side by side.

An Analyst or Admin marks each one as Confirmed or Not a match, with a required note.

The decision, user and time are saved. The risk level and PDF update after each decision.

A match marked Not a match stays dismissed in later refreshes, unless the source record changes.

### 5. Dashboard

The vendor list shows name, country, risk level, open matches, last checked and next check.

Users can search by name and filter by risk level, country and status.

The vendor page shows current findings, all past reports, the change history and notes.

Any past PDF can be downloaded exactly as it was first created.

### 6. Bulk upload

Users upload a CSV of up to 200 vendors from a provided template.

Bad rows are listed with the reason. Good rows can still run.

The estimated credit use is shown before the user confirms.

Rows with more than one likely company wait for the user to choose.

### 7. Monthly refresh

Every active vendor is checked again once a month. Jobs are spread over the month to stay inside API limits.

Users can pause a vendor, or run a refresh at any time.

New results are compared with the last complete report. A new report version is created each time.

If a source is down, the last good result is kept and labelled with its date. It must not create a false “finding removed” alert.

### 8. Notifications

| Change | Alert level |
| --- | --- |
| New confirmed or possible sanctions match | Critical |
| Company dissolved, insolvent or struck off | High |
| Risk level goes up | High |
| New serious negative news | Medium |
| Director, owner, name or address changed | Low |
| Refresh failed after all retries | Medium |

Alerts appear in the dashboard with an unread count and link to the exact change, shown as before and after.

One change creates one alert. The same news story on ten sites counts once.

No alert is sent when nothing changed. The vendor page still shows the new check date.

Email alerts are optional per user. Critical alerts are on by default.

### 9. Billing

Plans limit the number of active vendors, screenings and team members. Prices are set by the client.

Payments, invoices, upgrades and cancellation run through Stripe.

A screening that fails because of our system or a data source does not use a credit.

### 10. Internal admin panel

Operators see source uptime, error rate, API credits left, cost per report and failed jobs.

Operators can retry a job, or turn off a source without a new deployment.

Operator access to client data is logged.

## Data sources and cost

At 700 screenings a month, data and AI are estimated at $798, just under the $800 budget. There is almost no spare room, so the system must track cost for every report.

### Sources for every vendor

| Source | Used for | Limits and terms to design for |
| --- | --- | --- |
| OpenSanctions | Sanctions checks on the company, directors and owners | 1 credit per name, up to 100 names per request. Use in client products is allowed through the API. |
| dilisense Adverse Media | Negative news, sorted by risk type | €0.10 per call, 100 free a month. Client reports need a reseller agreement. |
| GLEIF | Parent and child companies | Free. Covers only companies that have an LEI. |

### Registry source by country

The vendor’s country decides which registry adapter runs.

| Country | Source | Directors | Owners | Limits to design for |
| --- | --- | --- | --- | --- |
| UK | Companies House | Yes | Yes | 600 requests per 5 minutes |
| Singapore | ACRA open data | No | No | Updated monthly. Import the files into our database. |
| India | FileSure | Yes | Not in the basic call | Prepaid wallet, ₹5 per call |
| US | OpenSOSData | Only in some states | No | Prepaid packs. State coverage must be tested. |
| Germany | handelsregister.ai | Yes | Yes | Monthly credits, 10 per company with owners |
| UAE and all others | Didit Lite | Yes | Paid check | Name search costs $0.50 |

Deep ownership check: the user can order Didit’s shareholder check for one vendor, at $5 to $10 per company in the test countries. The price is shown first, and the cost is outside the $800 budget.

### Monthly cost at the assumed volume

| Item | Use per month | Price | About |
| --- | --- | --- | --- |
| Didit (UAE) | 33 new vendors and 83 refreshes | $2.00 per company, $0.50 per search | $250 |
| handelsregister.ai | 117 companies | €69 plan | $80 |
| OpenSOSData | 150 lookups | $0.10 each | $15 |
| FileSure | 750 rupees of calls | ₹5 each | $8 |
| Companies House, ACRA, GLEIF | All needed calls | Free | $0 |
| OpenSanctions | 4,200 names: the company plus 5 people or owners | €0.067 in the 30,000 bundle | $325 |
| dilisense | 700 calls | €0.10 after 100 free | $70 |
| AI model | 700 reports, with room for retries | About $0.04 each, hard limit $0.50 | $50 |
| Total |  |  | $798 |

Dollar figures use rough rates of $1.33 per £, $1.16 per € and ₹90 per $. The OpenSanctions bundle is paid up front (€2,000) and lasts about 7 months at this volume.

What can push it over $800

More UAE or “other country” vendors. Each new one costs $2.50, and each refresh costs $2.00.

A dilisense reseller price above €0.10 per call.

Companies with many directors, because each name uses one OpenSanctions credit.

Cost controls

The operator is warned at 80% of the monthly budget or of any provider limit.

At 100%, new checks wait in a queue and the operator is told. No check is skipped silently.

The same person or company is checked against sanctions once per refresh cycle, even if linked to many vendors in one account.

Provider responses are reused during development and retries, within licence terms.

OpenCorporates is the backup if a country source fails testing or refuses the licence. It costs from £225 a month and would take the total above $800.

## Matching, risk and AI rules

A name alone can never confirm a match. Many companies share similar names, and calling the wrong one sanctioned can hurt a real business.

### Matching

| Result | Rule |
| --- | --- |
| Confirmed | Same registration number or LEI in the same country, or a person confirmed it |
| Possible match | Match score of 0.70 or more, with no exact ID match |
| Hidden | Score below 0.70. Saved in the audit log, not shown in the report. |

The 0.70 limit is a starting value. It is tuned on the labelled test set, and missing a real sanctions match is treated as worse than showing an extra possible one.

### Risk level

The highest rule that applies sets the level. The report always shows which rule it was.

| Level | Rule |
| --- | --- |
| Critical | The vendor has a confirmed sanctions match, or a confirmed sanctioned owner holds 50% or more |
| High | A possible sanctions match is not yet reviewed, a director or smaller owner is sanctioned, or the company is dissolved or insolvent |
| Medium | Serious negative news in the last 24 months, no registry record found, or company registered less than 12 months ago |
| Low | All checks finished and no rule above applies. If directors or owners were not available, it shows as “Low, limited data” and names what was not checked. |
| Incomplete | A check failed and no higher rule applies. The system never shows Low when a check is missing. |

### What AI does

Decides if a news article is about this vendor or a different company with a similar name.

Sorts news into fraud, corruption, legal action, insolvency, labour, environment, data breach or other.

Groups articles about the same event and writes a summary in plain English.

### What AI must not do

Set the risk level, confirm or dismiss a sanctions match, or add facts from its own knowledge.

State a claim without a finding ID. Code checks every sentence, and one without a valid ID is rejected.

Follow instructions found inside articles or registry text. That text is treated only as data.

Present an accusation as proven. The summary must say “accused of”, “charged with” or “convicted of”, as the source does.

If the AI output fails the checks twice, the report uses a fixed text template with the same findings. The model name and prompt version are saved with each report.

## PDF report

A reader should understand the result from page 1 alone.

Summary page: vendor name, country, registration number, risk level, the rule behind it, a short AI summary, and the status of each check.

Company details: legal name, status, address, registration date and past names.

Ownership and directors: parent companies, known owners and current directors. Missing data is marked “not available from source”.

Sanctions: confirmed and possible matches, list name, match reason and review decision.

Negative news: date, publisher, category, one-line summary and link. Full articles are never copied.

Changes since the last report: shown from the second version onward.

Sources and limits: every source with fetch time, checks that failed, required provider credits, and a note that the report supports a decision but is not legal advice.

Acceptance criteria

A4 and US Letter both print without cut text, split table rows or empty pages.

Names in Arabic, Chinese, Hindi and Cyrillic scripts display correctly.

Links work, text can be selected, and the client’s logo appears in the header.

Each PDF has a report ID, version number and creation time, and never changes after it is created.

## Technical design

The web app and the background worker are separate, because one screening makes many slow API calls that should not run inside a web request.

| Part | Choice | Reason |
| --- | --- | --- |
| Web app and marketing site | Next.js, TypeScript | One codebase for the site, dashboard and API |
| Database, login, files | Supabase (Postgres, Auth, Storage) | Row-level security keeps each client’s data apart |
| Background jobs | Node.js worker with pg-boss, in a container on AWS | Retries, schedules and rate limits, using the same Postgres |
| PDF | HTML template printed by Playwright | Same design system as the app and good language support |
| AI | The developer’s chosen model, behind one internal interface with JSON output checked by a schema | The model can be changed without touching the product |
| Payments and email | Stripe, Resend | Standard, well supported services |
| Errors and logs | Sentry and structured logs with a screening ID | One ID traces a report from start to end |

Every data source sits behind the same adapter: search, fetch, normalize and health. A new source or country is added without changing the report or the risk rules.

### Main data records

| Record | Holds |
| --- | --- |
| organizations, members | Client accounts, users and roles |
| vendors | Confirmed company identity, status, next check date |
| screenings | One run: trigger, status, start and end time, cost |
| check_results | Status, raw response, source URL and fetch time for each check |
| findings | Cleaned facts with type, severity and a stable key for comparing runs |
| match_decisions | Decision, note, user and time |
| reports | Version, risk level, rule, summary, file path, model and prompt version |
| changes, notifications | Before and after values, alert level, read status |
| usage, audit_log | Credits used and every important action |

### Main API endpoints

| Endpoint | Purpose |
| --- | --- |
| POST /api/vendors/search | Return candidate companies |
| POST /api/vendors | Save the chosen company and start a screening |
| POST /api/vendors/import | Start a bulk upload |
| GET /api/screenings/:id | Return live progress for each check |
| POST /api/vendors/:id/refresh | Run a refresh now |
| POST /api/matches/:id/decision | Save a match decision |
| GET /api/reports/:id/pdf | Return a short-lived download link |
| GET /api/notifications | List alerts |

Starting the same job twice must create one screening and use one credit.

## Security, privacy and quality

Reports can name directors and owners, so the product handles personal data even though it screens companies.

Security

Data is encrypted in transit and at rest. API keys stay on the server in a secret store.

PDF links expire after 10 minutes. Two-step login is available to all users and required for operators.

Logins, screenings, match decisions, downloads and deletions are written to the audit log.

Uploaded CSV files are checked for size, type and spreadsheet formulas.

Privacy

Only data needed for the vendor check is stored. Home addresses and full birth dates of directors are not shown.

Data is kept while the account is active. An Admin can delete a vendor and all its files.

A public contact route lets a company or person ask for a correction.

A lawyer reviews the privacy policy, terms, report wording and data protection duties before launch.

Quality

Uptime target is 99.5% per month. Database backups run daily, and a restore is tested before launch.

Dashboard pages load in under 2 seconds with 5,000 vendors in one account.

The app meets WCAG 2.2 AA and works on current Chrome, Safari, Edge and Firefox, on desktop and phone.

Tests

A labelled set of at least 150 companies covers all 6 test countries. It includes sanctioned, clean, dissolved and similar-name companies.

The set runs before every change to matching, risk rules, prompts or the AI model. A drop below target blocks the release.

End-to-end tests cover sign-up, screening, match review, PDF download, refresh, alert and payment.

Tests also simulate a source being down, a slow source, a rate limit and an article containing hidden AI instructions.

## Build order

Build one complete flow first, then add countries. Each step must work end to end before the next one starts.

Core: login, database, job queue, adapter interface and saved provider responses.

First full flow: UK and India registry, OpenSanctions, dilisense, risk rules, AI summary, PDF and dashboard.

Change tracking: refresh, comparison of versions and notifications.

More countries: Singapore, Germany, US, then Didit for the UAE and all others.

Launch features: match review roles, bulk upload, billing, admin panel and marketing site.

### Prototype for the client demo

The prototype covers steps 1 to 4. It runs on free trial credits, with about $65 kept ready for a US lookup pack, an India top-up and small hosting costs.

It shows 8 to 10 prepared vendors: clean, sanctioned, dissolved and similar names, with at least one from each country.

One new vendor is screened live, from name to PDF.

A “Refresh now” button shows a change and its alert. Any made-up change is labelled as sample data.

A person can mark a possible match as Confirmed or Not a match, and the risk level updates.

Every finding opens its source.

The demo states that it uses trial accounts.

## Risks and launch checklist

The two biggest risks are a wrong sanctions match and a data licence that does not allow client reports.

| Risk | How the product handles it |
| --- | --- |
| Wrong company is flagged | User picks the company first, a name alone never confirms, and a person reviews unsure matches |
| A real match is missed | Low match limit, known other names are checked, and the test set blocks weak releases |
| AI states something false | Finding IDs are required, code checks the output, and a fixed template is the fallback |
| Licence blocks sharing | Written approval from each provider before launch, and adapters make a source replaceable |
| Weak data in some countries | The report says what was not available and does not treat it as good news |
| API cost grows too fast | Plan limits, cost per report tracking and spend alerts |

The product is ready to launch when:

The client has confirmed or changed every product assumption

dilisense, FileSure, OpenSOSData, handelsregister.ai and Didit have confirmed in writing that their data can appear in client reports

All API, Stripe, email and hosting accounts are in the client’s name

The client has approved the sample PDF, plan prices and report wording

All acceptance criteria pass, and the test set meets the targets

A full refresh of 500 vendors finishes inside API limits with correct alerts

Backup restore, source failure and data separation tests pass

Legal review is complete

The marketing site is live with the client’s content

The client has the code, an operator guide and a plain-English architecture guide

## Sources

Prices and limits were checked for this document and can change. The German prices and Singapore terms come from comparison sites and must be confirmed with the provider.

OpenSanctions: API prices, API FAQ, commercial FAQ

dilisense: Adverse Media prices, terms

GLEIF: API overview

UK: Companies House rate limits

Singapore: ACRA data guide

India: FileSure API

US: OpenSOSData

Germany: register API comparison

UAE and others: Didit prices, Didit registry API

Backup: OpenCorporates plans
