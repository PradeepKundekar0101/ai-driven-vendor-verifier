import { PgBoss } from "pg-boss";

export const SCREEN = "screen";
export const SCREEN_RETRIES = 2;
export const REBUILD = "rebuild-report";
export const TICK = "schedule-refreshes";

const shared = globalThis as { boss?: Promise<PgBoss> };

/** The web app only adds jobs, the worker runs and schedules them. */
export function queue(role: "web" | "worker" = "web"): Promise<PgBoss> {
  return (shared.boss ??= (async () => {
    const boss = new PgBoss({ connectionString: process.env.DATABASE_URL, ...(role === "web" && { supervise: false, schedule: false, max: 2 }) });
    boss.on("error", (error) => console.error("Queue error:", error.message));
    await boss.start();
    // A US state lookup alone may take 5 minutes.
    await boss.createQueue(SCREEN, { retryLimit: SCREEN_RETRIES, retryDelay: 10, expireInSeconds: 900 });
    await boss.createQueue(REBUILD, { retryLimit: 5, retryDelay: 10, retryBackoff: true, expireInSeconds: 300 });
    await boss.createQueue(TICK, { retryLimit: 0 });
    return boss;
  })().catch((error) => {
    shared.boss = undefined;
    throw error;
  }));
}
