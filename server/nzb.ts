import { AppError, upstream } from './errors';
import { describeNetworkError, extractErrorMessage, USER_AGENT } from './net';
import type { FetchLike } from './dto';

export const MAX_NZB_BYTES = 20 * 1024 * 1024;

/** Build a safe .nzb filename from a release title. */
export function nzbFilename(title: string): string {
  const cleaned = title
    .replace(/[\u0000-\u001f<>:"/\\|?*]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.nzb$/i, '');
  const limited = cleaned.slice(0, 150).trim();
  return `${/[a-z0-9]/i.test(limited) ? limited : 'release'}.nzb`;
}

/** Check that downloaded bytes look like an NZB document, not an HTML or error page. */
export function assertNzbBytes(bytes: Buffer, label = 'Indexer'): void {
  if (!bytes.length) throw upstream(`${label} returned an empty NZB file.`);
  if (bytes.length > MAX_NZB_BYTES) throw upstream('The NZB file is larger than the 20 MB limit.');
  const head = bytes.subarray(0, 4096).toString('utf8').replace(/^\uFEFF/, '').trimStart();
  if (/<nzb[\s>]/i.test(head)) return;
  const errMatch = /<error\b([^>]*?)\/?>/i.exec(head);
  if (errMatch) {
    const description = /\bdescription\s*=\s*"([^"]*)"/i.exec(errMatch[1] ?? '')?.[1] ?? 'unknown error';
    throw upstream(`${label} refused the NZB: ${description}`);
  }
  if (/<html|<!doctype html/i.test(head)) {
    throw upstream(`${label} returned a web page instead of an NZB file. The API key may have expired.`);
  }
  throw upstream(`${label} did not return a valid NZB file. The release may have expired or your API key may be wrong.`);
}

/** Fetch an NZB from the indexer using the server, so download clients do not need the indexer key. */
export async function fetchNzb(url: string, fetchImpl: FetchLike = fetch, timeoutMs = 30_000): Promise<Buffer> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw upstream('The indexer gave an invalid NZB download URL.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw upstream('The indexer gave an NZB download URL with an unsupported scheme.');
  }

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'GET',
      headers: { Accept: 'application/x-nzb, application/xml, text/xml, */*;q=0.5', 'User-Agent': USER_AGENT },
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw upstream(describeNetworkError(error, 'The indexer', timeoutMs));
  }

  if (!response.ok) {
    const snippet = (await response.text().catch(() => '')).slice(0, 8192);
    const detail = extractErrorMessage(snippet);
    if (response.status === 401 || response.status === 403) {
      throw upstream(`The indexer rejected the NZB download (HTTP ${response.status}). Your API key may be wrong or expired.`);
    }
    if (response.status === 404 || response.status === 410) {
      throw upstream(`The NZB is no longer available (HTTP ${response.status}). Refresh the feed and try again.`);
    }
    if (response.status === 429) {
      throw upstream('The indexer rate limit was reached while downloading the NZB. Try again later.');
    }
    throw upstream(`The indexer returned HTTP ${response.status} for the NZB download.${detail ? ` ${detail}` : ''}`);
  }

  const contentLength = Number(response.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > MAX_NZB_BYTES) {
    throw upstream('The NZB file is larger than the 20 MB limit.');
  }

  const chunks: Buffer[] = [];
  let total = 0;
  if (response.body) {
    const reader = response.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_NZB_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw upstream('The NZB file is larger than the 20 MB limit.');
      }
      chunks.push(Buffer.from(value));
    }
  } else {
    const buffer = Buffer.from(await response.arrayBuffer());
    total = buffer.byteLength;
    chunks.push(buffer);
  }
  const bytes = Buffer.concat(chunks, total);
  try {
    assertNzbBytes(bytes);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw upstream('The indexer did not return a valid NZB file.');
  }
  return bytes;
}
