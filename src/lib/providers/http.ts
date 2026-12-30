export class SourceError extends Error {}
/** The source answered, and has no such record. */
export class NotFoundError extends SourceError {}
/** The key is wrong, or its account has no lookups left. Trying again does not help. */
export class KeyError extends SourceError {}

type Options = { source: string; timeoutMs?: number; attempts?: number; waitMs?: number };

/** Up to 3 attempts. Only a timeout, a network error, a 429 or a 5xx is worth another try. */
export async function fetchJson<T>(url: string | URL, init: RequestInit, options: Options): Promise<T> {
  const { source, timeoutMs = 20_000, attempts = 3, waitMs = 1_000 } = options;
  let problem = "";
  for (let attempt = 1; attempt <= attempts; attempt++) {
    let retryAfter = 0;
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (res.ok) return (await res.json()) as T;
      if (res.status === 404) throw new NotFoundError(`${source} has no such record`);
      if (res.status === 402) throw new KeyError(`${source} has no lookups left on this account`);
      if (res.status === 401 || res.status === 403) throw new KeyError(`${source} refused the API key`);
      problem = `${source} answered with status ${res.status}`;
      if (res.status !== 429 && res.status < 500) throw new SourceError(problem);
      retryAfter = Number(res.headers.get("retry-after")) * 1000 || 0;
    } catch (error) {
      if (error instanceof SourceError) throw error;
      problem = error instanceof SyntaxError ? `${source} sent an unreadable answer`
        : (error as Error).name === "TimeoutError" ? `${source} did not answer in ${timeoutMs / 1000} seconds`
        : `${source} could not be reached`;
    }
    if (attempt < attempts) await new Promise((r) => setTimeout(r, Math.min(Math.max(retryAfter, waitMs * 2 ** (attempt - 1)), 30_000)));
  }
  throw new SourceError(problem);
}

export function requireKey(name: string, source: string): string {
  const key = process.env[name];
  if (!key) throw new SourceError(`${source} is not connected yet`);
  return key;
}
