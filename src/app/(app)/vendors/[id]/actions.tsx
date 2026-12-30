"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { call } from "@/components/call";
import { StatusMark } from "@/components/ui";
import { STATUS_TEXT } from "@/lib/report-html";
import { CHECK_LABELS, CHECKS, type CheckName, type CheckStatus } from "@/lib/types";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true); setError("");
    try { await work(); router.refresh(); return true; } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  };
  return { busy, error, run, router, message: error && <p role="alert" className="mt-2 font-medium text-critical">{error}</p> };
}

export function VendorActions({ id, paused, checking }: { id: string; paused: boolean; checking: boolean }) {
  const { busy, run, message } = useAction();
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={busy || checking} onClick={() => run(() => call(`/api/vendors/${id}/refresh`, "POST"))}>{checking ? "Checking" : "Refresh now"}</button>
        <button className="btn" disabled={busy} onClick={() => run(() => call(`/api/vendors/${id}`, "PATCH", { paused: !paused }))}>{paused ? "Resume monthly checks" : "Pause monthly checks"}</button>
      </div>{message}
    </div>
  );
}

const POLL_MS = 1200;
export function Progress({ screeningId, first }: { screeningId: string; first: boolean }) {
  const router = useRouter();
  const [checks, setChecks] = useState<Partial<Record<CheckName, CheckStatus>>>({});
  const [lost, setLost] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, stopped = false;
    const poll = async () => {
      try {
        const res = await fetch(`/api/screenings/${screeningId}`);
        if (!res.ok) throw new Error();
        const data: { status: string; check_results: { check_name: CheckName; status: CheckStatus }[] } = await res.json();
        setChecks(Object.fromEntries(data.check_results.map((c) => [c.check_name, c.status]))); setLost(false);
        if (!["queued", "running"].includes(data.status)) return router.refresh();
      } catch { setLost(true); }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [screeningId, router]);
  const done = CHECKS.every((c) => checks[c] && !["waiting", "running"].includes(checks[c]!));
  return (
    <section aria-live="polite" className="sheet mb-6 p-6 sm:p-8">
      <h2>{done ? "Writing the report" : first ? "Checking this company" : "Checking for changes"}</h2>
      <p className="hint mb-5 mt-1">{lost ? "Connection lost. Trying again." : "You can leave this page. The check goes on."}</p>
      <ul className="grid gap-x-6 gap-y-4 sm:grid-cols-5">{CHECKS.map((c) => {
        const status = checks[c] ?? "waiting";
        return <li key={c} className="flex items-start gap-2.5"><StatusMark status={status} /><span className="text-sm leading-5"><span className={`block font-medium ${status === "waiting" ? "text-muted" : ""}`}>{CHECK_LABELS[c]}</span><span className="text-muted">{STATUS_TEXT[status]}</span></span></li>;
      })}</ul>
    </section>
  );
}

/** Waits for the worker to write the new report version. */
export function AutoReload() {
  const router = useRouter();
  useEffect(() => { const timer = setInterval(() => router.refresh(), 2000); return () => clearInterval(timer); }, [router]);
  return null;
}

export function MatchReview({ id, subject, current }: { id: string; subject: string; current: "confirmed" | "dismissed" | null }) {
  const { busy, run, message } = useAction();
  const [open, setOpen] = useState(current === null);
  if (!open) return <button className="link mt-3 text-sm font-medium" onClick={() => setOpen(true)}>Change this decision</button>;
  return (
    <form className="mt-7 max-w-xl" onSubmit={async (e) => {
      e.preventDefault();
      const form = new FormData(e.currentTarget, (e.nativeEvent as SubmitEvent).submitter);
      if (await run(() => call(`/api/matches/${id}/decision`, "POST", { decision: form.get("decision"), note: form.get("note") }))) setOpen(false);
    }}>
      <label htmlFor={`note-${id}`} className="label">Is this the same as {subject}? Say how you know.</label>
      <textarea id={`note-${id}`} name="note" required maxLength={2000} rows={2} className="input" />
      <div className="mt-2 flex flex-wrap gap-2">
        <button name="decision" value="dismissed" className="btn" disabled={busy}>Not a match</button>
        <button name="decision" value="confirmed" className="btn btn-danger" disabled={busy}>Confirm match</button>
      </div>{message}
    </form>
  );
}

export function Notes({ id, notes }: { id: string; notes: string }) {
  const { busy, run, message } = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <form onChange={() => setSaved(false)} onSubmit={async (e) => {
      e.preventDefault();
      setSaved(await run(() => call(`/api/vendors/${id}`, "PATCH", { notes: new FormData(e.currentTarget as HTMLFormElement).get("notes") })));
    }}>
      <textarea name="notes" aria-label="Notes" defaultValue={notes} maxLength={5000} rows={3} className="input" />
      <button className="btn mt-2" disabled={busy}>Save notes</button> <span role="status" className="ml-2 text-sm text-muted">{saved && "Notes saved."}</span>{message}
    </form>
  );
}

export function DeleteVendor({ id, name }: { id: string; name: string }) {
  const { busy, run, router, message } = useAction();
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <section className="mt-6 flex flex-wrap items-center justify-between gap-4 pl-6 sm:pl-8">
      <p className="hint">Deleting removes every report, PDF and decision for this vendor.</p>
      <button className="btn btn-danger" onClick={() => dialog.current?.showModal()}>Delete vendor</button>
      <dialog ref={dialog} aria-labelledby="delete-title" className="m-auto w-[min(28rem,calc(100%-2rem))] rounded-2xl border border-line p-6 sm:p-7 text-ink backdrop:bg-ink/40">
        <h2 id="delete-title">Delete {name}?</h2>
        <p className="mb-6 mt-2 text-muted">All reports, PDFs, decisions and alerts for this vendor are deleted for everyone. This cannot be undone.</p>
        <div className="flex gap-2">
          <button className="btn btn-danger" disabled={busy} onClick={() => run(async () => { await call(`/api/vendors/${id}`, "DELETE"); router.push("/vendors"); })}>Delete vendor</button>
          <button className="btn" onClick={() => dialog.current?.close()}>Keep vendor</button>
        </div>{message}
      </dialog>
    </section>
  );
}
