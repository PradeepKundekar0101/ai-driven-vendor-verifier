import { Logo, RiskTag, StatusMark, Verdict } from "@/components/ui";

const EXAMPLE = [["Company registration", "Active since 12 Nov 2001"], ["Directors", "1 listed"], ["Ownership", "2 owners, 62% and 38%"], ["Sanctions", "1 match to review"], ["Negative news", "Nothing in 24 months"]];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,34rem)_1fr]">
      <main className="flex flex-col bg-white px-6 py-8 sm:px-14">
        <Logo />
        <div className="my-auto w-full max-w-sm py-12">{children}</div>
      </main>
      <aside className="hidden flex-col justify-center border-l border-line px-12 py-12 lg:flex xl:px-20">
        <p className="max-w-md text-[2.5rem] font-semibold leading-[1.1] tracking-[-0.035em] text-balance">Know who you are about to pay.</p>
        <p className="mb-10 mt-4 max-w-md text-base text-muted">Registry records, sanctions lists and the news, checked in one report. Every finding links to its source.</p>
        <figure className="max-w-xl">
          <div className="sheet overflow-hidden">
            <p className="flex items-center justify-between gap-4 px-8 py-5"><span className="font-medium">Elbquenz Maschinenbau GmbH</span><span className="hint">Germany</span></p>
            <Verdict level="high" label="High" rule="A possible sanctions match is not reviewed yet." />
            <ul className="divide-y divide-line px-8 py-2">{EXAMPLE.map(([check, result]) => (
              <li key={check} className="flex items-center gap-3 py-3"><StatusMark status="done" /><span className="font-medium">{check}</span>
                <span className="ml-auto text-right text-sm text-muted">{check === "Sanctions" ? <RiskTag level="high" label={result} /> : result}</span></li>))}</ul>
          </div>
          <figcaption className="hint mt-3">Example report about an invented company.</figcaption>
        </figure>
      </aside>
    </div>
  );
}
