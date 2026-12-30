"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { call } from "@/components/call";
import { Name, SampleNote } from "@/components/ui";
import { US_STATES } from "@/lib/countries";
import type { Candidate } from "@/lib/providers/types";

type Result = { searchId: string; source: string; problem: string | null; notice: string | null; candidates: Omit<Candidate, "ref">[] };

export function NewScreening({ countries }: { countries: { code: string; name: string }[] }) {
  const router = useRouter();
  const [country, setCountry] = useState("");
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState<"search" | "start" | null>(null);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (result) heading.current?.focus(); }, [result]);

  async function run(kind: "search" | "start", work: () => Promise<void>) {
    setBusy(kind); setError("");
    try { await work(); } catch (e) { setError((e as Error).message); setBusy(null); }
  }
  const search = (form: FormData) => run("search", async () => {
    setResult(null);
    setResult(await call<Result>("/api/vendors/search", "POST", Object.fromEntries(form)));
    setBusy(null);
  });
  const start = (form: FormData) => run("start", async () => {
    const choice = form.get("choice");
    if (choice === null) throw new Error("Choose a company first.");
    const { vendorId } = await call<{ vendorId: string }>("/api/vendors", "POST", { searchId: result!.searchId, choice: choice === "none" ? null : Number(choice) });
    router.push(`/vendors/${vendorId}`);
  });
  const field = (name: string, label: string, hint?: string) => (
    <div><label htmlFor={name} className="label">{label}</label><input id={name} name={name} className="input" autoComplete="off" aria-describedby={hint && `${name}-hint`} />{hint && <p id={`${name}-hint`} className="hint mt-1">{hint}</p>}</div>
  );

  return (
    <div className="max-w-2xl">
      <form onSubmit={(e) => { e.preventDefault(); search(new FormData(e.currentTarget)); }} onChange={() => result && setResult(null)} className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-[3fr_2fr]">
          <div><label htmlFor="name" className="label">Company name</label><input id="name" name="name" required minLength={2} maxLength={200} autoComplete="off" className="input" /></div>
          <div><label htmlFor="country" className="label">Country</label>
            <select id="country" name="country" required value={country} onChange={(e) => setCountry(e.target.value)} className="input"><option value="" disabled>Choose a country</option>{countries.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</select></div>
        </div>
        {country === "US" && <div><label htmlFor="region" className="label">State of registration</label>
          <select id="region" name="region" required defaultValue="" className="input sm:max-w-xs" aria-describedby="region-hint"><option value="" disabled>Choose a state</option>{Object.entries(US_STATES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</select>
          <p id="region-hint" className="hint mt-1">Each US state has its own registry. A live lookup can take a few minutes.</p></div>}
        <details>
          <summary className="link w-fit">Add details for a better match</summary>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">{field("registrationNumber", "Registration number")}{field("lei", "LEI", "20 letters and digits")}{field("website", "Website")}</div>
        </details>
        <button className={`btn ${result ? "" : "btn-primary"}`} disabled={busy !== null}>{busy === "search" ? "Searching the registry" : "Find company"}</button>
      </form>

      {result && (
        <form onSubmit={(e) => { e.preventDefault(); start(new FormData(e.currentTarget)); }} className="mt-10">
          <h2 ref={heading} tabIndex={-1} className="mb-1 outline-none">{result.candidates.length ? "Which company is it?" : "No company found"}</h2>
          <p className="hint mb-4">{result.candidates.length ? "The full check starts after you choose." : `${result.source} has no company with this name. Check the spelling, or continue without a registry record.`}</p>
          {(result.notice || result.problem) && <p className="mb-4 border-l-4 border-medium pl-4">{result.notice ?? result.problem}</p>}
          <fieldset className="border-y border-line"><legend className="sr-only">Companies found</legend>
            {result.candidates.map((c, i) => (
              <label key={i} className="flex cursor-pointer gap-3 border-b border-line px-2 py-3 hover:bg-wash has-checked:bg-wash">
                <input type="radio" name="choice" value={i} className="mt-1 size-4 shrink-0 accent-brand" />
                <span className="min-w-0"><span className="font-semibold"><Name>{c.name}</Name></span> {c.isSample && <SampleNote />}
                  <span className="block text-sm">{c.address ?? "Address not available"}</span>
                  <span className="hint block">{c.registrationNumber ? `Registration number ${c.registrationNumber}` : "No registration number"}, {c.statusText.toLowerCase()}</span></span>
              </label>
            ))}
            <label className="flex cursor-pointer gap-3 px-2 py-3 hover:bg-wash has-checked:bg-wash">
              <input type="radio" name="choice" value="none" className="mt-1 size-4 shrink-0 accent-brand" />
              <span><span className="font-semibold">Not in this list</span><span className="hint block">Check the name for sanctions and news only. {result.notice || result.problem ? "The report says that the registry was not checked." : "The report says that no registry record was found."}</span></span>
            </label>
          </fieldset>
          <button className="btn btn-primary mt-5" disabled={busy !== null}>{busy === "start" ? "Starting" : "Start screening"}</button>
        </form>
      )}
      <p role="alert" className="mt-4 font-semibold text-critical">{error}</p>
    </div>
  );
}
