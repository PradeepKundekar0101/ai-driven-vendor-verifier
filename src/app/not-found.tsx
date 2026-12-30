import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col items-center justify-center px-5 text-center">
      <h1>This page does not exist</h1>
      <p className="mb-6 mt-3 text-muted">The vendor may have been deleted, or the link is wrong.</p>
      <Link href="/vendors" className="btn">Go to vendors</Link>
    </main>
  );
}
