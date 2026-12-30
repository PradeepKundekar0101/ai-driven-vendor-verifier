"use client";
import { useActionState } from "react";
import type { FormState } from "./actions";

type Field = { name: string; label: string; type: string; autoComplete: string; hint?: string };
export function AuthForm({ action, fields, submit }: { action: (state: FormState, form: FormData) => Promise<FormState>; fields: Field[]; submit: string }) {
  const [state, run, busy] = useActionState(action, {});
  if (state.done) return <p role="status" className="border-l-4 border-brand pl-4 text-lg">{state.done}</p>;
  return (
    <form action={run} className="space-y-4" noValidate>
      {fields.map((f) => (
        <div key={f.name}>
          <label htmlFor={f.name} className="label">{f.label}</label>
          <input id={f.name} name={f.name} type={f.type} autoComplete={f.autoComplete} required className="input"
            defaultValue={f.name === "email" ? state.email : undefined} aria-describedby={f.hint ? `${f.name}-hint` : undefined} />
          {f.hint && <p id={`${f.name}-hint`} className="hint mt-1">{f.hint}</p>}
        </div>
      ))}
      {state.error && <p role="alert" className="font-semibold text-critical">{state.error}</p>}
      <button className="btn btn-primary w-full" disabled={busy}>{busy ? "One moment" : submit}</button>
    </form>
  );
}
