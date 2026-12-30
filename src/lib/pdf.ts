import { chromium, type Browser } from "playwright";

const SIZES = { a4: "A4", letter: "Letter" } as const;
let browser: Promise<Browser> | undefined;

/** One browser stays open for the whole worker. A crashed one is replaced. */
async function open(): Promise<Browser> {
  const current = await browser?.catch(() => undefined);
  if (current?.isConnected()) return current;
  return (browser = chromium.launch());
}
export async function closeBrowser() {
  await (await browser)?.close();
  browser = undefined;
}

export async function renderPdfs(html: string, footer: string): Promise<Record<keyof typeof SIZES, Buffer>> {
  // The report needs no script and no network, so text from a source can never run or load anything.
  const context = await (await open()).newContext({ javaScriptEnabled: false, offline: true });
  try {
    const page = await context.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdf = (format: string) => page.pdf({
      format, printBackground: true, displayHeaderFooter: true, tagged: true, outline: true, preferCSSPageSize: false, headerTemplate: "<span></span>",
      footerTemplate: `<div style="width:100%;padding:0 15mm;font:7.5pt Helvetica,Arial,sans-serif;color:#55547a;display:flex;justify-content:space-between"><span>${footer.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`,
      margin: { top: "16mm", bottom: "18mm", left: "15mm", right: "15mm" },
    });
    return { a4: await pdf(SIZES.a4), letter: await pdf(SIZES.letter) };
  } finally {
    await context.close();
  }
}
