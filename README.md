# Vendor Screening

Type a company name and a country, pick the right company, and get a risk report with a source for every finding.
Vendors are checked again every month, and changes create alerts.

This is the client demo from the PRD (build steps 1 to 4).
The design is in [docs/prd.md](docs/prd.md) and the build plan is in [docs/superpowers/plans](docs/superpowers/plans/2026-12-30-prototype.md).

## Start it

You need Node 24 or newer (built and tested on 26), pnpm and Docker.

```bash
pnpm install
pnpm exec playwright install chromium
npx supabase start
bash scripts/local-env.sh
```

Then run the web app and the worker in two terminals:

```bash
pnpm dev
```

```bash
pnpm worker
```

Add the demo account and the ten sample companies:

```bash
pnpm seed
```

Open http://localhost:3060.
The demo email and password are in `.env.local`.
Emails from sign-up and password reset arrive in the local inbox at http://127.0.0.1:55324.

## Connect the data sources

Put the keys in `.env.local` and restart both programs.
`.env.example` lists every name.

| Key | What it adds | Without it |
| --- | --- | --- |
| `OPENSANCTIONS_API_KEY` | Sanctions check | The check fails and the report is Incomplete |
| `DILISENSE_API_KEY` | Negative news | The check fails and the report is Incomplete |
| `ANTHROPIC_API_KEY` | News sorting and a written summary, about $0.02 to $0.15 per report | Only articles with the company in the headline count, the report says how many were not judged, and the summary comes from a fixed template |
| `COMPANIES_HOUSE_API_KEY` | UK registry, free, 600 requests per 5 minutes. A check uses about 4. The key must come from a "Live" application, a "Test" key only works on their sandbox | GLEIF stands in |
| `FILESURE_API_KEY` | India registry | GLEIF stands in |
| `HANDELSREGISTER_API_KEY` | Germany registry | GLEIF stands in |
| `OPENSOSDATA_API_KEY` | US state registries. 10 free live lookups per account, then $0.10 each. Saved answers up to a week old are free, 100 a month | GLEIF stands in |
| `DIDIT_API_KEY` | Registries in other countries | GLEIF stands in |

Singapore (ACRA open data) and GLEIF need no key.
An unfinished or partly finished check never reads as "nothing found".

dilisense sends at most 10 articles per category.
The report says so when it has more.
They can raise the limit for your key on request.

## Demo script

1. Open Elbquenz Maschinenbau GmbH, compare the possible sanctions match, and mark it "Not a match" with a note. The risk goes from High to Low and a new PDF version is made.
2. Open Tanjong Reeflow Supplies and press "Refresh now". A new possible match raises the risk and creates an alert.
3. Refresh Suryaketu Komponents to see an insolvency, and Qasrdelta General Trading to see a news source that is down.
4. Screen a real company: "Grabtaxi" in Singapore.

Sample companies are invented and always carry a "Sample data" label.

## Test it

```bash
pnpm typecheck
```

```bash
pnpm test
```

```bash
pnpm e2e
```

`pnpm test` needs the local Supabase, with the worker stopped.
`pnpm e2e` needs Supabase, the worker and the web app.

## Before production

- Install Noto fonts on the worker server, or Arabic, Chinese and Hindi names in PDFs show as empty boxes.
- Set `NEXT_PUBLIC_APP_URL`, and add the same address to the redirect URLs in Supabase Auth.
- Connect an email service in Supabase Auth. The built-in one is for tests only.
