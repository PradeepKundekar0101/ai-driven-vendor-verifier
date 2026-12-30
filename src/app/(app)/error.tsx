"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <><h1>This page could not load</h1><p className="my-4">Your data is safe. Try again in a moment.</p><button className="btn" onClick={reset}>Try again</button></>;
}
