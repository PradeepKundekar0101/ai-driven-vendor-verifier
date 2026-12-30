import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto max-w-5xl px-5 py-20">
      <h1>This page does not exist</h1>
      <p className="my-4">The vendor may have been deleted, or the link is wrong.</p>
      <Link href="/vendors" className="btn">Go to vendors</Link>
    </main>
  );
}
