import { Logo } from "@/components/ui";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,30rem)_1fr]">
      <main className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="my-auto max-w-sm py-12">{children}</div>
      </main>
      <aside className="hidden flex-col justify-center gap-10 bg-ink px-16 text-white lg:flex">
        <p className="max-w-lg text-4xl font-bold leading-tight tracking-[-0.02em]">Know who you are about to pay.</p>
        <ol className="max-w-md text-lg">
          {["Type a company name and its country.", "Pick the right company from the registry.", "Read the risk report. Every finding links to its source."].map((step, i) => (
            <li key={step} className="flex gap-5 border-t border-white/25 py-4"><span className="font-bold tabular-nums">{i + 1}</span>{step}</li>
          ))}
        </ol>
      </aside>
    </div>
  );
}
