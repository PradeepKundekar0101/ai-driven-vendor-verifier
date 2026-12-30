# Vendor Screening Prototype Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Build the PRD's "Prototype for the client demo": name and country in, sourced PDF risk report out, with refresh, change alerts and match review.

**Architecture:** One package holds a Next.js web app and a separate Node worker.
They share pure logic in `src/lib` and one Supabase Postgres, with pg-boss as the queue.
Every source returns the same normalized records, and code (never AI) turns those into findings, a risk level and a diff.

**Tech Stack:** Next.js 16, TypeScript, Tailwind 4, Supabase (Postgres, Auth, Storage), pg-boss, Playwright PDF, Anthropic SDK behind one function, Vitest.

**Spec:** [docs/prd.md](../../prd.md), [docs/data-source-research.md](../../data-source-research.md)

## Scope

In: PRD build steps 1 to 4, all six country sources, 10 sample vendors.
Later (PRD step 5): bulk CSV, Stripe billing, admin panel, invites, marketing site, Google login, email alerts, deep ownership check.

## Global Constraints

- A name alone never confirms a sanctions match. Possible is score >= 0.70. Below that is hidden and kept in the raw response.
- Risk order: Critical, High, Medium, Incomplete, Low. Never Low when a check failed.
- A failed check is never shown as "no issues found".
- AI never sets risk, never confirms or dismisses a match, and every summary sentence must cite a valid finding ID. Two failures fall back to a template.
- AI spend per report is capped at $0.50.
- A stored PDF never changes. Every change makes a new version.
- Links to PDFs expire after 10 minutes.
- Every table has `org_id` and row-level security.
- Sample data is always labelled as sample data, in the app and in the PDF.
- No em dashes, no box shadows.

## My calls (not in the PRD)

- **No API key means "source not connected", which counts as a failed check.** It is never replaced by made-up data. Sample vendors are separate, fictional companies.
- **GLEIF stands in for a registry whose key is missing.** It is free and has registration numbers, so real companies with an LEI work before any account exists. Directors and owners show "Not available".
- **Singapore uses the live data.gov.sg API**, not a file import. Import the files when volume grows.
- **"Serious" news** is fraud, corruption, legal action, insolvency or data breach, or anything where someone was charged or convicted.
- **A match decision creates a new report version** but no alert, because the user made the change.

## Conflict found

OpenSOSData publishes a median lookup of 58 s and a p95 of 175 s for US states.
The PRD wants 95% of reports in under 2 minutes, so US vendors will probably miss that target.

## Review Focus

- A source fails during a refresh: old findings stay, labelled with their date, and no "removed" alert appears.
- A dismissed match returns only when the source record changes.
- Two clicks on "Refresh now" create one screening.
- An article that contains instructions to the AI changes nothing.
- A viewer, or a member of another organization, cannot read or decide anything they should not.

## Tasks

### Task 1: Rules (`src/lib/{types,matching,risk,diff}.ts`)
Produces: `Finding`, `CheckState`, `classifyMatch()`, `assessRisk(findings, checks, now)`, `diffFindings(prev, next, checks)`.
- [x] Write failing tests for every row in the PRD risk, matching and alert tables, then implement.

### Task 2: Sources (`src/lib/providers/*`)
Produces: `registryFor(country): RegistrySource` with `search(query)` and `fetch(ref)`; `checkSanctions()`, `fetchNews()`, `fetchGroup()`; sample source.
- [x] Test each parser against payloads in the shape the provider documents, plus 429, 5xx and timeout retries.

### Task 3: AI (`src/lib/ai.ts`)
Produces: `sortNews()`, `writeSummary()`, `validateSummary()`, `templateSummary()`.
- [x] Test: unknown finding ID rejected, uncited sentence rejected, two failures use the template, injected article text stays data.

### Task 4: Database (`supabase/migrations/*`)
- [x] Tables from the PRD, RLS, private `reports` bucket, organization created at sign-up.
- [x] Integration test: a second organization reads zero rows from every table and cannot sign a file URL.

### Task 5: Pipeline and worker (`src/lib/screening.ts`, `src/lib/report-html.ts`, `worker/index.ts`)
- [x] Run checks, save each as it finishes, build report and PDF, diff, notify, schedule the next check.
- [x] Integration test: first run, refresh with change, refresh with source down, decision, double refresh.

### Task 6: Web app (`src/app/*`)
- [x] Sign up and in, new screening, live progress, vendor list, vendor page, match review, alerts, PRD API endpoints.

### Task 7: Verify
- [x] Browser walk-through of the demo script on desktop and phone width, PDF checked visually in A4 and Letter.
