import { validateSafeExternalUrl } from "./security";

const FETCH_TIMEOUT_MS = 5000;
const MAX_FETCH_BYTES = 32_768;
const MAX_REDIRECTS = 2;

export type SafeFetchResult =
  | { ok: true; finalUrl: string; response: Response }
  | { ok: false; errorCode: string; error: string };

/**
 * Executes fetch with an AbortController timeout guard.
 */
export async function fetchWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init?: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    return await fetchImpl(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Streams an HTTP response up to MAX_FETCH_BYTES to avoid memory exhaustion on large payloads.
 */
export async function readResponseBoundedText(response: Response): Promise<string> {
  if (!response.body) {
    const text = await response.text();
    return text.slice(0, MAX_FETCH_BYTES);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let result = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_FETCH_BYTES) {
        const excess = totalBytes - MAX_FETCH_BYTES;
        const sliced = value.subarray(0, Math.max(0, value.byteLength - excess));
        result += decoder.decode(sliced, { stream: false });
        await reader.cancel();
        break;
      }
      result += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }

  return result;
}

async function fetchHop(
  fetchImpl: typeof fetch,
  currentUrl: string,
  hop: number,
): Promise<SafeFetchResult> {
  const response = await fetchWithTimeout(fetchImpl, currentUrl, {
    redirect: "manual",
    headers: {
      Accept: "text/html,application/json,text/plain",
      "User-Agent": "AegisOps-AutonomousAgent/1.0",
    },
  });

  if (response.status < 300 || response.status >= 400) {
    return { ok: true, finalUrl: currentUrl, response };
  }

  if (hop >= MAX_REDIRECTS) {
    return {
      ok: false,
      errorCode: "TOO_MANY_REDIRECTS",
      error: "Exceeded maximum safe redirect hops (2).",
    };
  }

  const location = response.headers.get("location");
  if (!location) {
    return {
      ok: false,
      errorCode: "INVALID_REDIRECT",
      error: "Redirect response missing Location header.",
    };
  }

  const nextUrl = validateSafeExternalUrl(new URL(location, currentUrl).toString());
  return fetchHop(fetchImpl, nextUrl, hop + 1);
}

/**
 * Performs a redirect-safe HTTPS fetch, re-validating every redirect target against SSRF guards.
 */
export async function fetchFollowingSafeRedirects(
  fetchImpl: typeof fetch,
  initialSafeUrl: string,
): Promise<SafeFetchResult> {
  return fetchHop(fetchImpl, initialSafeUrl, 0);
}
