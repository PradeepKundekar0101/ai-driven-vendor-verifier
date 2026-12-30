"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <div className="sheet px-6 py-16 text-center"><h1>This page could not load</h1><p className="mb-6 mt-3 text-muted">Your data is safe. Try again in a moment.</p><button className="btn" onClick={reset}>Try again</button></div>;
}
