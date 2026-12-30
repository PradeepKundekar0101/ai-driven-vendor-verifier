import { pool } from "@/lib/db";
import { closeBrowser } from "@/lib/pdf";
import { queue, REBUILD, SCREEN, SCREEN_RETRIES, TICK } from "@/lib/queue";
import { failScreening, rebuildReport, runScreening, startDueRefreshes } from "@/lib/screening";

const boss = await queue("worker");
const options = { localConcurrency: 4, pollingIntervalSeconds: 0.5, includeMetadata: true } as const;

await boss.work<{ screeningId: string }>(SCREEN, options, async ([job]) => {
  try {
    await runScreening(job.data.screeningId);
  } catch (error) {
    console.error(`Screening ${job.data.screeningId}, try ${job.retryCount + 1}:`, error);
    if (job.retryCount >= SCREEN_RETRIES) await failScreening(job.data.screeningId, "Something went wrong on our side. Run the check again.");
    throw error;
  }
});
await boss.work<{ vendorId: string }>(REBUILD, options, async ([job]) => {
  await rebuildReport(job.data.vendorId);
});
await boss.work(TICK, async () => {
  const started = await startDueRefreshes();
  if (started) console.log(`Started ${started} due refreshes`);
});
await boss.schedule(TICK, "*/10 * * * *");
console.log("Worker is ready");

for (const signal of ["SIGINT", "SIGTERM"] as const)
  process.once(signal, async () => {
    await boss.stop({ graceful: true, timeout: 30_000 });
    await closeBrowser();
    await pool().end();
    process.exit(0);
  });
