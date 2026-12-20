import { AppError, asErrorMessage, redactSecrets, upstream } from './errors';
import type { FetchLike } from './dto';
import { appendEndpoint, describeNetworkError, extractErrorMessage, fetchWithTimeout, readBodyText } from './net';
import type { DownloaderConfig } from './store';

export interface DeliveryPayload {
  title: string;
  filename: string;
  /** The NZB bytes to upload. When null, the downloader fetches the NZB from nzbUrl. */
  nzb: Buffer | null;
  nzbUrl: string;
}

export interface DeliveryResult {
  remoteId: string;
  transfer: 'upload' | 'link';
}

function basicAuthHeader(username: string, password: string): Record<string, string> {
  if (!username && !password) return {};
  const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
  return { Authorization: `Basic ${token}` };
}

function safeUpstreamDetail(body: string, secrets: string[]): string {
  const raw = extractErrorMessage(body) ?? '';
  return redactSecrets(raw, secrets).slice(0, 300).trim();
}

// ---------------------------------------------------------------------------
// SABnzbd
// ---------------------------------------------------------------------------

function sabApiUrl(downloader: Pick<DownloaderConfig, 'url'>, params: Record<string, string | undefined>): string {
  const endpoint = appendEndpoint(downloader.url, '/api');
  const url = new URL(endpoint);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') url.searchParams.set(key, value);
  }
  return url.toString();
}

function sabHeaders(downloader: Pick<DownloaderConfig, 'username' | 'password'>, extra: Record<string, string> = {}): Record<string, string> {
  return { Accept: 'application/json', ...basicAuthHeader(downloader.username, downloader.password), ...extra };
}

function parseSabResponse(body: string, label: string, apiKey: string): Record<string, unknown> {
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    const detail = safeUpstreamDetail(body, [apiKey]);
    throw upstream(`${label} returned an unexpected response.${detail ? ` ${detail}` : ' Check that this is the SABnzbd API URL.'}`);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw upstream(`${label} returned an unexpected response.`);
  }
  const record = data as Record<string, unknown>;
  if (typeof record.error === 'string' && record.error.trim()) {
    throw upstream(`${label}: ${redactSecrets(record.error.trim(), [apiKey])}`);
  }
  return record;
}

function sabHttpError(status: number, body: string, label: string, apiKey: string): AppError {
  const detail = safeUpstreamDetail(body, [apiKey]);
  if (status === 401) return upstream(`${label} requires a username and password (HTTP 401). Check the optional login fields.`);
  if (status === 403) return upstream(`${label} refused the request (HTTP 403).${detail ? ` ${detail}` : ' Check the API key.'}`);
  if (status === 404) return upstream(`${label} API was not found at /api. Check the URL.`);
  return upstream(`${label} returned HTTP ${status}.${detail ? ` ${detail}` : ''}`);
}

async function sabAdd(
  downloader: DownloaderConfig,
  payload: DeliveryPayload,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<{ remoteId: string }> {
  const label = downloader.name;
  const fail = (error: unknown) => {
    if (error instanceof AppError) throw upstream(redactSecrets(error.message, [downloader.apiKey, downloader.password]));
    throw upstream(`${label}: ${redactSecrets(asErrorMessage(error), [downloader.apiKey, downloader.password])}`);
  };

  if (payload.nzb) {
    const url = sabApiUrl(downloader, {
      mode: 'addfile',
      output: 'json',
      apikey: downloader.apiKey,
      cat: downloader.category || undefined,
    });
    const form = new FormData();
    const bytes = new Uint8Array(payload.nzb.byteLength);
    bytes.set(payload.nzb);
    form.append('name', new Blob([bytes], { type: 'application/x-nzb' }), payload.filename);
    let response: Response;
    try {
      response = await fetchWithTimeout(fetchImpl, url, { method: 'POST', headers: sabHeaders(downloader), body: form }, label, timeoutMs);
    } catch (error) {
      fail(error);
      throw error;
    }
    const body = await readBodyText(response, 1_000_000);
    if (!response.ok) throw sabHttpError(response.status, body, label, downloader.apiKey);
    const data = parseSabResponse(body, label, downloader.apiKey);
    const ids = Array.isArray(data.nzo_ids) ? data.nzo_ids.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
    if (data.status !== true || ids.length === 0) {
      throw upstream(`${label} did not accept the NZB.${typeof data.error === 'string' ? ` ${redactSecrets(data.error, [downloader.apiKey])}` : ''}`);
    }
    return { remoteId: ids[0] as string };
  }

  const url = sabApiUrl(downloader, {
    mode: 'addurl',
    name: payload.nzbUrl,
    output: 'json',
    apikey: downloader.apiKey,
    cat: downloader.category || undefined,
    nzbname: payload.title,
  });
  let response: Response;
  try {
    response = await fetchWithTimeout(fetchImpl, url, { method: 'GET', headers: sabHeaders(downloader) }, label, timeoutMs);
  } catch (error) {
    fail(error);
    throw error;
  }
  const body = await readBodyText(response, 1_000_000);
  if (!response.ok) throw sabHttpError(response.status, body, label, downloader.apiKey);
  const data = parseSabResponse(body, label, downloader.apiKey);
  const ids = Array.isArray(data.nzo_ids) ? data.nzo_ids.filter((id): id is string => typeof id === 'string' && id.length > 0) : [];
  if (data.status !== true || ids.length === 0) {
    throw upstream(`${label} did not accept the NZB link.${typeof data.error === 'string' ? ` ${redactSecrets(data.error, [downloader.apiKey])}` : ''}`);
  }
  return { remoteId: ids[0] as string };
}

// ---------------------------------------------------------------------------
// NZBGet
// ---------------------------------------------------------------------------

export function nzbgetRpcUrl(rawUrl: string): string {
  const base = rawUrl.replace(/\/+$/, '');
  if (/\/jsonrpc$/i.test(base)) return base;
  if (/\/xmlrpc$/i.test(base)) return base.replace(/\/xmlrpc$/i, '/jsonrpc');
  return `${base}/jsonrpc`;
}

async function nzbgetRpc<T>(
  downloader: DownloaderConfig,
  method: string,
  params: unknown[],
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<T> {
  const label = downloader.name;
  const secrets = [downloader.apiKey, downloader.password];
  const url = nzbgetRpcUrl(downloader.url);
  let response: Response;
  try {
    response = await fetchWithTimeout(
      fetchImpl,
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...basicAuthHeader(downloader.username, downloader.password),
        },
        body: JSON.stringify({ method, params, id: 1 }),
      },
      label,
      timeoutMs,
    );
  } catch (error) {
    throw upstream(redactSecrets(asErrorMessage(error), secrets));
  }
  const body = await readBodyText(response, 2_000_000);
  if (response.status === 401) {
    throw upstream(`${label} rejected the username or password (HTTP 401).`);
  }
  if (response.status === 404) {
    throw upstream(`${label} JSON-RPC endpoint was not found. Check the URL (usually http://host:6789).`);
  }
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    if (!response.ok) {
      const detail = safeUpstreamDetail(body, secrets);
      throw upstream(`${label} returned HTTP ${response.status}.${detail ? ` ${detail}` : ''}`);
    }
    throw upstream(`${label} returned an unexpected response. Check that this is the NZBGet JSON-RPC URL.`);
  }
  const record = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  if (record.error) {
    const err = record.error;
    const message = typeof err === 'string' ? err : asErrorMessage((err as { message?: string }).message ?? err);
    throw upstream(`${label}: ${redactSecrets(message, secrets)}`);
  }
  if (!response.ok) {
    throw upstream(`${label} returned HTTP ${response.status}.`);
  }
  return record.result as T;
}

async function nzbgetAppend(
  downloader: DownloaderConfig,
  payload: DeliveryPayload,
  fetchImpl: FetchLike,
  timeoutMs: number,
): Promise<{ remoteId: string }> {
  const content = payload.nzb ? payload.nzb.toString('base64') : payload.nzbUrl;
  const params = [
    payload.filename,
    content,
    downloader.category || '',
    downloader.priority ?? 0,
    false,
    false,
    '',
    0,
    'SCORE',
    [],
  ];
  const result = await nzbgetRpc<number>(downloader, 'append', params, fetchImpl, timeoutMs);
  if (typeof result !== 'number' || !Number.isFinite(result) || result <= 0) {
    throw upstream(`${downloader.name} did not accept the NZB (result: ${String(result)}). Check for a duplicate or a full queue.`);
  }
  return { remoteId: String(result) };
}

// ---------------------------------------------------------------------------
// Public functions
// ---------------------------------------------------------------------------

/** Send an NZB to SABnzbd or NZBGet. Uploads bytes when present, otherwise sends the link. */
export async function sendToDownloader(
  downloader: DownloaderConfig,
  payload: DeliveryPayload,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 45_000,
): Promise<DeliveryResult> {
  const transfer: 'upload' | 'link' = payload.nzb ? 'upload' : 'link';
  try {
    const result =
      downloader.type === 'sabnzbd'
        ? await sabAdd(downloader, payload, fetchImpl, timeoutMs)
        : await nzbgetAppend(downloader, payload, fetchImpl, timeoutMs);
    return { remoteId: result.remoteId, transfer };
  } catch (error) {
    if (error instanceof AppError) {
      throw upstream(redactSecrets(error.message, [downloader.apiKey, downloader.password]));
    }
    throw upstream(redactSecrets(describeNetworkError(error, downloader.name, timeoutMs), [downloader.apiKey, downloader.password]));
  }
}

/** Test the connection and credentials for SABnzbd or NZBGet. */
export async function testDownloader(downloader: DownloaderConfig, fetchImpl: FetchLike = fetch, timeoutMs = 15_000): Promise<{ version: string; message: string }> {
  const secrets = [downloader.apiKey, downloader.password];
  try {
    if (downloader.type === 'sabnzbd') {
      const url = sabApiUrl(downloader, { mode: 'version', output: 'json', apikey: downloader.apiKey });
      let response: Response;
      try {
        response = await fetchWithTimeout(fetchImpl, url, { method: 'GET', headers: sabHeaders(downloader) }, downloader.name, timeoutMs);
      } catch (error) {
        if (error instanceof AppError) throw upstream(redactSecrets(error.message, secrets));
        throw error;
      }
      const body = await readBodyText(response, 500_000);
      if (!response.ok) throw sabHttpError(response.status, body, downloader.name, downloader.apiKey);
      const data = parseSabResponse(body, downloader.name, downloader.apiKey);
      const version = typeof data.version === 'string' && data.version ? data.version : 'unknown version';
      return { version, message: `Connected to SABnzbd ${version}.` };
    }
    const result = await nzbgetRpc<unknown>(downloader, 'version', [], fetchImpl, timeoutMs);
    const version = typeof result === 'string' && result ? result : 'unknown version';
    return { version, message: `Connected to NZBGet ${version}.` };
  } catch (error) {
    if (error instanceof AppError) throw upstream(redactSecrets(error.message, secrets));
    throw upstream(redactSecrets(asErrorMessage(error), secrets));
  }
}
