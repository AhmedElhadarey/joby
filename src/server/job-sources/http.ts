import { env } from "@/server/env";

/**
 * The one place a job source reaches the network.
 *
 * Every board gets the same identifying User-Agent, the same timeout and the
 * same retry rule, so a slow or rude source cannot be introduced by accident.
 * We identify honestly as this tool: RemoteOK's robots.txt allows `*` but
 * disallows several AI crawlers by name, and pretending to be a browser — or
 * to be one of those crawlers — would be the wrong answer to both.
 */
export interface FetchOptions {
  timeoutMs?: number;
  /** Retried once on a 429 or 5xx, after honouring Retry-After if sane. */
  retry?: boolean;
  headers?: Record<string, string>;
}

export class SourceHttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    message: string,
  ) {
    super(message);
    this.name = "SourceHttpError";
  }
}

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_RETRY_DELAY_MS = 5_000;

async function once(
  url: string,
  options: FetchOptions,
  accept: string,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  );
  try {
    return await fetch(url, {
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "user-agent": env.JOB_SOURCE_USER_AGENT,
        accept,
        ...options.headers,
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(
  url: string,
  options: FetchOptions,
  accept: string,
): Promise<Response> {
  let response = await once(url, options, accept);

  const retriable = response.status === 429 || response.status >= 500;
  if (retriable && options.retry !== false) {
    // Honour Retry-After when it is a small number of seconds; a board asking
    // us to wait an hour is telling us to give up for this run, not to sleep.
    const after = Number(response.headers.get("retry-after"));
    const waitMs =
      Number.isFinite(after) && after > 0
        ? Math.min(after * 1000, MAX_RETRY_DELAY_MS)
        : 1_000;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    response = await once(url, options, accept);
  }

  if (!response.ok) {
    throw new SourceHttpError(
      response.status,
      url,
      `${url} responded ${response.status} ${response.statusText}`,
    );
  }
  return response;
}

export async function fetchJson<T>(
  url: string,
  options: FetchOptions = {},
): Promise<T> {
  const response = await fetchWithRetry(url, options, "application/json");
  return (await response.json()) as T;
}

export async function fetchText(
  url: string,
  options: FetchOptions = {},
): Promise<string> {
  const response = await fetchWithRetry(
    url,
    options,
    "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8",
  );
  return await response.text();
}
