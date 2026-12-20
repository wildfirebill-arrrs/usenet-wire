import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ActivityResponse, DownloaderDto, FeedResponse, IndexerDto, ProwlarrCatalogDetailDto, ProwlarrCatalogSummaryDto, ProwlarrConfigDto, ProwlarrConnectResponse, ProwlarrImportResultDto, ProwlarrIndexerDto, RefreshResponse, SearchResponse, SendResponse, SimpleOkResponse, StatusResponse } from '../shared/types';
import { createApp, type AppContext } from '../server/app';
import { SAMPLE_NZB, listenApp, sendJson, sendXml, startStub, type CapturedRequest, type StubServer } from './helpers';

const NEWZNAB_KEY = 'indexer-key-12345678';
const HYDRA_KEY = 'hydra-key-12345678';
const SAB_KEY = 'sab-key-12345678';
const NZBGET_PASSWORD = 'nzbget-pass-12345678';
const PROWLARR_KEY = 'prowlarr-key-12345678';
const ALL_KEYS = [NEWZNAB_KEY, HYDRA_KEY, SAB_KEY, NZBGET_PASSWORD, PROWLARR_KEY];

interface MockItem {
  guid: string;
  title: string;
  pubDate: string;
  categoryIds: number[];
  categoryText: string;
  size: number;
  grabs: number;
  nzbPath: string;
}

const DUNE: MockItem = {
  guid: 'dune-1',
  title: 'Dune.Part.Two.2024.2160p.UHD.BluRay.x265-GRP',
  pubDate: 'Sat, 19 Dec 2026 12:00:00 +0000',
  categoryIds: [2045],
  categoryText: 'Movies > UHD',
  size: 64_424_509_440,
  grabs: 42,
  nzbPath: '/nzb/dune-1.nzb',
};

const UBUNTU: MockItem = {
  guid: 'ubuntu-1',
  title: 'Ubuntu.24.04.LTS.Desktop.amd64',
  pubDate: 'Fri, 18 Dec 2026 08:30:00 +0000',
  categoryIds: [4020],
  categoryText: 'PC > ISO',
  size: 6_000_000_000,
  grabs: 7,
  nzbPath: '/nzb/ubuntu-1.nzb',
};

const BLOCKED: MockItem = {
  guid: 'blocked-1',
  title: 'Blocked.Link.Release.2026.1080p.WEB-DL',
  pubDate: 'Fri, 18 Dec 2026 07:00:00 +0000',
  categoryIds: [2040],
  categoryText: 'Movies > HD',
  size: 4_000_000_000,
  grabs: 1,
  nzbPath: '/nzb/blocked.nzb',
};

const EXPIRED: MockItem = {
  guid: 'expired-1',
  title: 'Expired.Release.2026.720p.WEB-DL',
  pubDate: 'Thu, 17 Dec 2026 07:00:00 +0000',
  categoryIds: [2040],
  categoryText: 'Movies > HD',
  size: 2_000_000_000,
  grabs: 1,
  nzbPath: '/nzb/expired.nzb',
};

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function rssXml(base: string, key: string, items: MockItem[], proxyId?: number): string {
  const rows = items
    .map((item) => {
      const downloadUrl =
        proxyId !== undefined
          ? `${base}/api/v1/indexer/${proxyId}/download?link=${item.guid}&file=${item.guid}&apikey=${key}`
          : `${base}${item.nzbPath}?apikey=${key}`;
      const attrs = [
        ...item.categoryIds.map((id) => `<newznab:attr name="category" value="${id}" />`),
        `<newznab:attr name="size" value="${item.size}" />`,
        `<newznab:attr name="grabs" value="${item.grabs}" />`,
      ].join('');
      return `<item>
        <title>${escapeXml(item.title)}</title>
        <guid isPermaLink="false">${escapeXml(item.guid)}</guid>
        <link>${escapeXml(downloadUrl)}</link>
        <pubDate>${escapeXml(item.pubDate)}</pubDate>
        <category>${escapeXml(item.categoryText)}</category>
        <enclosure url="${escapeXml(downloadUrl)}" length="${item.size}" type="application/x-nzb" />
        ${attrs}
      </item>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:newznab="http://newznab.com/DTD/2010/feeds/attributes/">
  <channel>
    <title>Stub Indexer</title>
    <newznab:response offset="0" total="${items.length}" />
    ${rows}
  </channel>
</rss>`;
}

const ERROR_XML = (code: string, description: string): string => `<?xml version="1.0"?><error code="${code}" description="${escapeXml(description)}"/>`;

const CAPS_XML = (title: string): string => `<?xml version="1.0"?><caps><server title="${escapeXml(title)}" version="1.0" /><searching><search available="yes" supportedParams="q" /></searching></caps>`;

const NEWZNAB_SCHEMA = {
  id: 0,
  name: 'Newznab',
  implementation: 'Newznab',
  configContract: 'NewznabSettings',
  protocol: 'usenet',
  privacy: 'private',
  description: 'Generic Newznab indexer',
  language: 'en-US',
  indexerUrls: [],
  supportsSearch: true,
  priority: 25,
  enable: false,
  fields: [
    { name: 'baseUrl', label: 'URL', type: 'textbox', value: '', advanced: false, hidden: 'false', order: 0 },
    { name: 'apiPath', label: 'API Path', type: 'textbox', value: '/api', advanced: true, hidden: 'false', order: 1 },
    { name: 'apiKey', label: 'API Key', type: 'password', value: '', advanced: false, hidden: 'false', privacy: 'apiKey', order: 2 },
    { name: 'categories', label: 'Categories', type: 'categories', value: [5000, 5040], advanced: false, hidden: 'false', order: 3, selectOptionsProviderAction: 'indexerCategories', selectOptions: [] },
    { name: 'additionalParameters', label: 'Additional Parameters', type: 'textbox', value: '', advanced: true, hidden: 'false', order: 4 },
    { name: 'infoField', label: 'Help', type: 'info', value: '<b>Helpful</b> text', hidden: 'false', order: 5 },
  ],
};

const PROWLARR_SCHEMA = [
  NEWZNAB_SCHEMA,
  {
    id: 0,
    name: 'Cardigann',
    implementation: 'Cardigann',
    configContract: 'CardigannSettings',
    protocol: 'torrent',
    fields: [],
    presets: [
      {
        id: 0,
        name: 'NZB.su',
        definitionName: 'nzbsu',
        implementation: 'Cardigann',
        configContract: 'CardigannSettings',
        protocol: 'usenet',
        privacy: 'private',
        description: 'NZB.su <b>Usenet</b> indexer',
        language: 'en-US',
        indexerUrls: ['https://nzb.su'],
        priority: 25,
        fields: [
          { name: 'definitionFile', type: 'hidden', hidden: 'true', value: 'nzbsu' },
          { name: 'baseUrl', label: 'URL', type: 'textbox', value: 'https://nzb.su', hidden: 'false' },
          { name: 'apiKey', label: 'API Key', type: 'password', value: '', hidden: 'false', privacy: 'apiKey' },
          { name: 'categories', label: 'Categories', type: 'select', value: 0, hidden: 'false', selectOptions: [{ value: 0, name: 'TV' }, { value: 1, name: 'Movies' }] },
        ],
      },
      {
        id: 0,
        name: 'Torrent Only',
        definitionName: 'torrentonly',
        implementation: 'Cardigann',
        configContract: 'CardigannSettings',
        protocol: 'torrent',
        fields: [],
      },
    ],
  },
];

const PROWLARR_INDEXERS = [
  { id: 5, name: 'Prowlarr Geek', enable: true, protocol: 'usenet', privacy: 'private', indexerUrls: ['https://geek.example'], supportsSearch: true },
  { id: 6, name: 'Prowlarr Torrents', enable: true, protocol: 'torrent', privacy: 'private', indexerUrls: ['https://torrents.example'], supportsSearch: true },
  { id: 7, name: 'Disabled Usenet', enable: false, protocol: 'usenet', privacy: 'private', indexerUrls: ['https://off.example'], supportsSearch: true },
];

const mockState: { lastProwlarrCreated: Record<string, unknown> | null } = { lastProwlarrCreated: null };

async function stubHandler(req: CapturedRequest, res: import('node:http').ServerResponse): Promise<void> {
  const { url, method, headers, text } = req;
  const base = `http://${headers.host}`;
  const pathname = url.pathname;

  // ---- Usenet indexer (also acts as NZBHydra2, which exposes Newznab under /api) ----
  if (pathname === '/api' && method === 'GET') {
    const key = url.searchParams.get('apikey') ?? '';
    const t = url.searchParams.get('t') ?? '';
    const validKey = key === NEWZNAB_KEY || key === HYDRA_KEY;
    if (t === 'caps') {
      if (!validKey) return sendXml(res, 200, ERROR_XML('100', 'Incorrect user credentials'));
      return sendXml(res, 200, CAPS_XML('Stub Newznab'));
    }
    if (!validKey) return sendXml(res, 200, ERROR_XML('100', 'Incorrect user credentials'));
    if (t !== 'search') return sendXml(res, 200, ERROR_XML('202', 'No such function'));
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
    let items: MockItem[];
    if (!q) items = [DUNE, UBUNTU];
    else if (q === 'dune') items = [DUNE];
    else if (q === 'ubuntu') items = [UBUNTU];
    else if (q === 'blocked') items = [BLOCKED];
    else if (q === 'expired') items = [EXPIRED];
    else items = [];
    return sendXml(res, 200, rssXml(base, key, items));
  }

  // ---- NZB downloads for direct indexers ----
  if (pathname.startsWith('/nzb/') && method === 'GET') {
    const key = url.searchParams.get('apikey') ?? '';
    if (pathname === '/nzb/blocked.nzb') return sendXml(res, 403, ERROR_XML('101', 'Account expired'));
    if (pathname === '/nzb/expired.nzb') return sendXml(res, 404, ERROR_XML('300', 'No such release'));
    if (key !== NEWZNAB_KEY && key !== HYDRA_KEY && key !== PROWLARR_KEY) return sendXml(res, 403, ERROR_XML('101', 'Bad key'));
    res.writeHead(200, { 'Content-Type': 'application/x-nzb' });
    res.end(SAMPLE_NZB);
    return;
  }

  // ---- SABnzbd ----
  if (pathname === '/sab/api' && (method === 'GET' || method === 'POST')) {
    if (url.searchParams.get('apikey') !== SAB_KEY) return sendJson(res, 200, { status: false, error: 'API Key Incorrect' });
    const mode = url.searchParams.get('mode');
    if (mode === 'version') return sendJson(res, 200, { version: '4.4.1' });
    if (mode === 'addfile') {
      if (text.includes('<nzb') && /filename="[^"]+\.nzb"/i.test(text)) return sendJson(res, 200, { status: true, nzo_ids: ['SABnzbd_nzo_sab1'] });
      return sendJson(res, 200, { status: false, error: 'No NZB file was sent' });
    }
    if (mode === 'addurl') {
      const name = url.searchParams.get('name') ?? '';
      if (name.includes('expired')) return sendJson(res, 200, { status: false, error: 'Download failed' });
      return sendJson(res, 200, { status: true, nzo_ids: ['SABnzbd_nzo_link1'] });
    }
  }

  // ---- NZBGet JSON-RPC ----
  if (pathname === '/nzbget/jsonrpc' && method === 'POST') {
    const expected = `Basic ${Buffer.from(`nzbget:${NZBGET_PASSWORD}`).toString('base64')}`;
    if (headers.authorization !== expected) return sendJson(res, 401, { error: { code: 401, message: 'Unauthorized' } });
    const rpc = JSON.parse(text) as { method: string; params: unknown[]; id: number };
    if (rpc.method === 'version') return sendJson(res, 200, { result: '24.0', id: rpc.id });
    if (rpc.method === 'append') return sendJson(res, 200, { result: 12, id: rpc.id });
    return sendJson(res, 200, { error: { code: -32601, message: 'Method not found' }, id: rpc.id });
  }

  // ---- Prowlarr ----
  if (pathname.startsWith('/api/v1/')) {
    const key = (headers['x-api-key'] as string | undefined) ?? url.searchParams.get('apikey') ?? '';
    if (key !== PROWLARR_KEY) return sendJson(res, 401, { message: 'Invalid API key' });
    if (pathname === '/api/v1/indexer/schema' && method === 'GET') return sendJson(res, 200, PROWLARR_SCHEMA);
    if (pathname === '/api/v1/appprofile' && method === 'GET') return sendJson(res, 200, [{ id: 1, name: 'Standard' }]);
    if (pathname === '/api/v1/indexer' && method === 'GET') return sendJson(res, 200, PROWLARR_INDEXERS);
    if (pathname === '/api/v1/indexer' && method === 'POST') {
      const body = JSON.parse(text) as Record<string, unknown>;
      if (body.name === 'Broken') {
        return sendJson(res, 400, [{ propertyName: 'BaseUrl', errorMessage: 'Unable to connect to indexer', severity: 'error' }]);
      }
      mockState.lastProwlarrCreated = body;
      return sendJson(res, 201, { ...body, id: 99 });
    }
    const proxy = /^\/api\/v1\/indexer\/(\d+)\/(newznab|download)$/.exec(pathname);
    if (proxy && method === 'GET') {
      const id = Number(proxy[1]);
      if (proxy[2] === 'newznab') return sendXml(res, 200, rssXml(base, PROWLARR_KEY, [DUNE, UBUNTU], id));
      res.writeHead(200, { 'Content-Type': 'application/x-nzb' });
      res.end(SAMPLE_NZB);
      return;
    }
    return sendJson(res, 404, { message: 'Not found' });
  }

  sendJson(res, 404, { error: 'Stub route not found' });
}

interface ApiResult<T> {
  status: number;
  data: T;
  text: string;
}

interface ApiClient {
  base: string;
  call: <T>(pathname: string, options?: { method?: string; body?: unknown }) => Promise<ApiResult<T>>;
  texts: string[];
  cleanup: () => Promise<void>;
  ctx: AppContext;
}

const cleanups: Array<() => Promise<void>> = [];
let stub: StubServer;

async function setup(): Promise<ApiClient> {
  mockState.lastProwlarrCreated = null;
  const dataDir = mkdtempSync(path.join(tmpdir(), 'usenet-wire-test-'));
  const ctx = createApp({ dataDir, secretKey: randomBytes(32), staticDir: null, intervalMs: 60_000 });
  const server = await listenApp(ctx.app);
  const cleanup = async (): Promise<void> => {
    await ctx.stop();
    await server.close();
    rmSync(dataDir, { recursive: true, force: true });
  };
  cleanups.push(cleanup);
  const texts: string[] = [];
  async function call<T>(pathname: string, options: { method?: string; body?: unknown } = {}): Promise<ApiResult<T>> {
    const response = await fetch(`${server.url}${pathname}`, {
      method: options.method ?? 'GET',
      headers: options.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await response.text();
    texts.push(text);
    let data: unknown = text;
    try {
      data = JSON.parse(text);
    } catch {
      // Keep text for non-JSON responses.
    }
    return { status: response.status, data: data as T, text };
  }
  return { base: server.url, call, texts, cleanup, ctx };
}

function assertNoSecrets(texts: string[], dataDir: string): void {
  for (const secret of ALL_KEYS) {
    for (const text of texts) expect(text).not.toContain(secret);
    expect(readFileSync(path.join(dataDir, 'config.json'), 'utf8')).not.toContain(secret);
    expect(readFileSync(path.join(dataDir, 'state.json'), 'utf8')).not.toContain(secret);
  }
  const stateFile = readFileSync(path.join(dataDir, 'state.json'), 'utf8');
  expect(stateFile).not.toContain('http://');
  expect(stateFile).not.toMatch(/t=get/i);
  const configFile = readFileSync(path.join(dataDir, 'config.json'), 'utf8');
  expect(configFile).toContain('enc:v1:');
}

describe('Usenet Wire backend integration', () => {
  beforeAll(async () => {
    stub = await startStub(stubHandler);
  });

  afterAll(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    await stub.close();
  });

  it('connects Newznab and NZBHydra2 indexers, refreshes a deduplicated feed, searches and sends to SABnzbd and NZBGet', async () => {
    const client = await setup();
    const { call, ctx } = client;
    const dataDir = ctx.store.dataDir;

    // Status before setup.
    const emptyStatus = await call<StatusResponse>('/api/status');
    expect(emptyStatus.status).toBe(200);
    expect(emptyStatus.data.indexers).toEqual({ total: 0, enabled: 0, healthy: 0, failing: 0, unchecked: 0 });
    expect(emptyStatus.data.refresh.intervalMs).toBe(300_000);

    // Add a direct Newznab indexer. A full /api URL is normalized to a base URL + API path.
    const created = await call<IndexerDto>('/api/indexers', {
      method: 'POST',
      body: { name: 'Geek', kind: 'newznab', baseUrl: `${stub.url}/api`, apiPath: '/api', apiKey: NEWZNAB_KEY, categories: [2000, 5000] },
    });
    expect(created.status).toBe(201);
    expect(created.data).toMatchObject({ name: 'Geek', kind: 'newznab', baseUrl: stub.url, apiPath: '/api', hasApiKey: true, apiKeyHint: '••••5678', enabled: true });
    expect(created.data).not.toHaveProperty('apiKey');
    expect(created.text).not.toContain('downloadUrl');

    // Add NZBHydra2 as an API-key search proxy (kind nzbhydra2, API path fixed to /api).
    const hydra = await call<IndexerDto>('/api/indexers', {
      method: 'POST',
      body: { name: 'Hydra', kind: 'nzbhydra2', baseUrl: `${stub.url}/api`, apiKey: HYDRA_KEY },
    });
    expect(hydra.status).toBe(201);
    expect(hydra.data).toMatchObject({ kind: 'nzbhydra2', baseUrl: stub.url, apiPath: '/api', hasApiKey: true });

    // Validation and connection testing.
    const missingKey = await call<{ error: string }>('/api/indexers', { method: 'POST', body: { name: 'No Key', kind: 'newznab', baseUrl: stub.url } });
    expect(missingKey.status).toBe(400);
    expect(missingKey.data.error).toMatch(/API key is required/);
    const duplicateName = await call<{ error: string }>('/api/indexers', { method: 'POST', body: { name: 'geek', kind: 'newznab', baseUrl: stub.url, apiKey: NEWZNAB_KEY } });
    expect(duplicateName.status).toBe(400);
    const badTest = await call<{ error: string }>('/api/indexers/test', { method: 'POST', body: { name: 'Bad', kind: 'newznab', baseUrl: stub.url, apiKey: 'wrong-key-000000' } });
    expect(badTest.status).toBe(502);
    expect(badTest.data.error).toMatch(/Incorrect user credentials/);
    const goodTest = await call<SimpleOkResponse>(`/api/indexers/${created.data.id}/test`, { method: 'POST' });
    expect(goodTest.status).toBe(200);
    expect(goodTest.data.message).toBe('Connected to Stub Newznab.');

    // Refresh the feeds now (the scheduler uses the same path every 5 minutes).
    const refreshed = await call<RefreshResponse>('/api/refresh', { method: 'POST' });
    expect(refreshed.status).toBe(200);
    expect(refreshed.data.run.trigger).toBe('manual');
    expect(refreshed.data.run.results.map((result) => [result.indexerName, result.ok, result.found, result.added])).toEqual([
      ['Geek', true, 2, 2],
      ['Hydra', true, 2, 2],
    ]);
    expect(refreshed.data.run.newCount).toBe(4);
    expect(refreshed.data.status.refresh.refreshing).toBe(false);
    expect(Date.parse(refreshed.data.status.refresh.nextRefreshAt ?? '')).toBeGreaterThan(Date.now());
    expect(refreshed.data.status.refresh.intervalMs).toBe(300_000);
    expect(refreshed.data.status.indexers).toEqual({ total: 2, enabled: 2, healthy: 2, failing: 0, unchecked: 0 });

    // Feed is deduplicated across indexers and hides URLs and keys.
    const feed = await call<FeedResponse>('/api/feed');
    expect(feed.data.items).toHaveLength(2);
    expect(feed.data.totalReleases).toBe(4);
    expect(feed.data.newCount).toBe(2);
    const dune = feed.data.items.find((item) => item.title.startsWith('Dune'))!;
    expect(dune).toMatchObject({ sourceCount: 2, bucketId: 2000, bucketLabel: 'Movies', categoryLabel: 'Movies · UHD', sizeBytes: DUNE.size, grabs: 42, isNew: true });
    expect(dune.sources.map((source) => source.indexerName).sort()).toEqual(['Geek', 'Hydra']);
    expect(dune.sources[0]!.ref).toMatch(/^feed:[a-f0-9]{20}$/);
    expect(feed.text).not.toContain('/nzb/');
    expect(feed.text).not.toContain('apikey=');
    expect(feed.text).not.toContain('downloadUrl');
    const ubuntu = feed.data.items.find((item) => item.title.startsWith('Ubuntu'))!;
    expect(ubuntu).toMatchObject({ sourceCount: 2, bucketId: 4000, bucketLabel: 'Software' });

    // Secrets and indexer download URLs are encrypted at rest.
    const configFile = readFileSync(path.join(dataDir, 'config.json'), 'utf8');
    const stateFile = readFileSync(path.join(dataDir, 'state.json'), 'utf8');
    expect(configFile).toContain('enc:v1:');
    expect(stateFile).toContain('enc:v1:');
    expect(stateFile).not.toContain('apikey=');
    expect(stateFile).not.toContain('/nzb/');

    // Live search across both indexers with API keys.
    const search = await call<SearchResponse>('/api/search', { method: 'POST', body: { query: 'dune' } });
    expect(search.status).toBe(200);
    expect(search.data.query).toBe('dune');
    expect(search.data.errors).toEqual([]);
    expect(search.data.items).toHaveLength(1);
    const searchDune = search.data.items[0]!;
    expect(searchDune.sourceCount).toBe(2);
    expect(searchDune.sources.every((source) => source.ref.startsWith('search:'))).toBe(true);
    const searchRequests = stub.requests.filter((request) => request.url.searchParams.get('q') === 'dune' && request.url.searchParams.get('t') === 'search');
    expect(searchRequests.some((request) => request.url.searchParams.get('apikey') === NEWZNAB_KEY)).toBe(true);
    expect(searchRequests.some((request) => request.url.searchParams.get('apikey') === HYDRA_KEY)).toBe(true);
    expect(searchRequests.every((request) => request.url.searchParams.get('extended') === '1')).toBe(true);
    expect(search.text).not.toContain(NEWZNAB_KEY);
    expect(search.text).not.toContain(HYDRA_KEY);

    const blockedSearch = await call<SearchResponse>('/api/search', { method: 'POST', body: { query: 'blocked' } });
    const expiredSearch = await call<SearchResponse>('/api/search', { method: 'POST', body: { query: 'expired' } });
    expect(blockedSearch.data.items).toHaveLength(1);
    expect(expiredSearch.data.items).toHaveLength(1);
    const emptySearch = await call<SearchResponse>('/api/search', { method: 'POST', body: { query: 'no-results-here' } });
    expect(emptySearch.data.items).toEqual([]);
    expect(emptySearch.data.errors).toEqual([]);

    // Add SABnzbd (API key) and test it.
    const sab = await call<DownloaderDto>('/api/downloaders', {
      method: 'POST',
      body: { name: 'SAB', type: 'sabnzbd', url: `${stub.url}/sab/api`, apiKey: SAB_KEY, category: 'movies' },
    });
    expect(sab.status).toBe(201);
    expect(sab.data).toMatchObject({ type: 'sabnzbd', url: `${stub.url}/sab`, category: 'movies', hasApiKey: true, apiKeyHint: '••••5678' });
    expect(sab.data).not.toHaveProperty('apiKey');
    const sabTest = await call<SimpleOkResponse>(`/api/downloaders/${sab.data.id}/test`, { method: 'POST' });
    expect(sabTest.status).toBe(200);
    expect(sabTest.data.message).toContain('4.4.1');

    // Send a feed release to SABnzbd. The server downloads the NZB and uploads it as a file.
    const sabSend = await call<SendResponse>('/api/send', { method: 'POST', body: { ref: dune.sources[0]!.ref, downloaderId: sab.data.id } });
    expect(sabSend.status).toBe(200);
    expect(sabSend.data.record).toMatchObject({ status: 'sent', transfer: 'upload', downloaderName: 'SAB', remoteId: 'SABnzbd_nzo_sab1', indexerName: dune.sources[0]!.indexerName });
    expect(sabSend.data.message).toContain('SAB');
    const sabUpload = stub.requests.find((request) => request.url.pathname === '/sab/api' && request.url.searchParams.get('mode') === 'addfile');
    expect(sabUpload).toBeDefined();
    expect(sabUpload!.method).toBe('POST');
    expect(sabUpload!.url.searchParams.get('apikey')).toBe(SAB_KEY);
    expect(sabUpload!.url.searchParams.get('cat')).toBe('movies');
    expect(sabUpload!.text).toContain('<nzb');
    expect(sabUpload!.text).toMatch(/filename="Dune\.Part\.Two[^"]*\.nzb"/);
    const nzbDownloads = stub.requests.filter((request) => request.url.pathname.startsWith('/nzb/'));
    expect(nzbDownloads.some((request) => request.url.pathname === '/nzb/dune-1.nzb')).toBe(true);

    // Add NZBGet (control username + password, no API key in NZBGet's API).
    const nzbget = await call<DownloaderDto>('/api/downloaders', {
      method: 'POST',
      body: { name: 'NZBGet', type: 'nzbget', url: `${stub.url}/nzbget/jsonrpc`, username: 'nzbget', password: NZBGET_PASSWORD, category: 'tv', priority: 50 },
    });
    expect(nzbget.status).toBe(201);
    expect(nzbget.data).toMatchObject({ type: 'nzbget', url: `${stub.url}/nzbget`, username: 'nzbget', category: 'tv', priority: 50, hasPassword: true });
    expect(nzbget.data).not.toHaveProperty('password');
    const nzbgetTest = await call<SimpleOkResponse>(`/api/downloaders/${nzbget.data.id}/test`, { method: 'POST' });
    expect(nzbgetTest.status).toBe(200);
    expect(nzbgetTest.data.message).toBe('Connected to NZBGet 24.0.');

    // Send a live search result to NZBGet. It receives base64 NZB content over JSON-RPC.
    const nzbgetSend = await call<SendResponse>('/api/send', { method: 'POST', body: { ref: searchDune.sources[0]!.ref, downloaderId: nzbget.data.id } });
    expect(nzbgetSend.status).toBe(200);
    expect(nzbgetSend.data.record).toMatchObject({ status: 'sent', transfer: 'upload', downloaderName: 'NZBGet', remoteId: '12' });
    const rpcRequest = [...stub.requests].reverse().find((request) => request.url.pathname === '/nzbget/jsonrpc' && (JSON.parse(request.text) as { method: string }).method === 'append');
    expect(rpcRequest).toBeDefined();
    expect(rpcRequest!.headers.authorization).toBe(`Basic ${Buffer.from(`nzbget:${NZBGET_PASSWORD}`).toString('base64')}`);
    const rpc = JSON.parse(rpcRequest!.text) as { method: string; params: unknown[] };
    expect(rpc.method).toBe('append');
    expect(String(rpc.params[0])).toMatch(/\.nzb$/);
    expect(rpc.params[1]).toBe(Buffer.from(SAMPLE_NZB).toString('base64'));
    expect(rpc.params[2]).toBe('tv');
    expect(rpc.params[3]).toBe(50);

    // If the server cannot download the NZB, fall back to sending the link to SABnzbd.
    const linkSend = await call<SendResponse>('/api/send', { method: 'POST', body: { ref: blockedSearch.data.items[0]!.sources[0]!.ref, downloaderId: sab.data.id } });
    expect(linkSend.status).toBe(200);
    expect(linkSend.data.record).toMatchObject({ status: 'sent', transfer: 'link', remoteId: 'SABnzbd_nzo_link1' });
    const addUrl = [...stub.requests].reverse().find((request) => request.url.pathname === '/sab/api' && request.url.searchParams.get('mode') === 'addurl');
    expect(addUrl).toBeDefined();
    expect(addUrl!.url.searchParams.get('name')).toContain('/nzb/blocked.nzb');
    expect(addUrl!.url.searchParams.get('cat')).toBe('movies');

    // If both the download and the link fallback fail, the send is reported as failed and saved in activity.
    const failedSend = await call<{ error: string }>('/api/send', { method: 'POST', body: { ref: expiredSearch.data.items[0]!.sources[0]!.ref, downloaderId: sab.data.id } });
    expect(failedSend.status).toBe(502);
    expect(failedSend.data.error).toMatch(/Could not download the NZB/);
    expect(failedSend.data.error).toMatch(/Download failed/);

    const activity = await call<ActivityResponse>('/api/activity');
    expect(activity.status).toBe(200);
    expect(activity.data.sends).toHaveLength(4);
    expect(activity.data.sends[0]).toMatchObject({ status: 'failed', downloaderName: 'SAB', title: EXPIRED.title });
    expect(activity.data.sends[0]!.error).toMatch(/Could not download the NZB/);
    expect(activity.data.sends.filter((send) => send.status === 'sent')).toHaveLength(3);
    expect(activity.data.runs.length).toBeGreaterThanOrEqual(1);
    expect(activity.data.runs[0]!.results).toHaveLength(2);

    const downloadersAfter = await call<DownloaderDto[]>('/api/downloaders');
    const sabAfter = downloadersAfter.data.find((item) => item.id === sab.data.id)!;
    expect(sabAfter.health.ok).toBe(false);
    expect(sabAfter.health.lastError).toMatch(/Could not download the NZB/);
    expect(sabAfter.hasApiKey).toBe(true);

    // Updating credentials with a blank secret keeps the stored secret.
    const updatedIndexer = await call<IndexerDto>(`/api/indexers/${created.data.id}`, {
      method: 'PUT',
      body: { name: 'Geek', kind: 'newznab', baseUrl: stub.url, apiPath: '/api', apiKey: '', categories: [2000, 5000], enabled: true },
    });
    expect(updatedIndexer.status).toBe(200);
    expect(updatedIndexer.data.hasApiKey).toBe(true);
    expect(ctx.store.config.indexers.find((item) => item.id === created.data.id)!.apiKey).toBe(NEWZNAB_KEY);
    const updatedSab = await call<DownloaderDto>(`/api/downloaders/${sab.data.id}`, {
      method: 'PUT',
      body: { name: 'SAB', type: 'sabnzbd', url: `${stub.url}/sab`, apiKey: '', category: 'movies', enabled: true },
    });
    expect(updatedSab.status).toBe(200);
    expect(updatedSab.data.hasApiKey).toBe(true);
    expect(ctx.store.config.downloaders.find((item) => item.id === sab.data.id)!.apiKey).toBe(SAB_KEY);
    const sabTestAgain = await call<SimpleOkResponse>(`/api/downloaders/${sab.data.id}/test`, { method: 'POST' });
    expect(sabTestAgain.status).toBe(200);

    // Pausing an indexer hides its releases from the feed.
    const paused = await call<IndexerDto>(`/api/indexers/${hydra.data.id}`, { method: 'PATCH', body: { enabled: false } });
    expect(paused.data.enabled).toBe(false);
    const feedAfterPause = await call<FeedResponse>('/api/feed');
    expect(feedAfterPause.data.totalReleases).toBe(2);
    expect(feedAfterPause.data.items.every((item) => item.sourceCount === 1)).toBe(true);
    const disabledSend = await call<{ error: string }>('/api/send', { method: 'POST', body: { ref: dune.sources.find((source) => source.indexerName === 'Hydra')!.ref, downloaderId: sab.data.id } });
    expect(disabledSend.status).toBe(409);

    // Removing an indexer removes its releases.
    const deleted = await call<SimpleOkResponse>(`/api/indexers/${hydra.data.id}`, { method: 'DELETE' });
    expect(deleted.status).toBe(200);
    const feedAfterDelete = await call<FeedResponse>('/api/feed');
    expect(feedAfterDelete.data.totalReleases).toBe(2);
    expect(feedAfterDelete.data.items.every((item) => item.sources.every((source) => source.indexerName === 'Geek'))).toBe(true);

    // Bad search reference and input validation.
    const expiredRef = await call<{ error: string }>('/api/send', { method: 'POST', body: { ref: 'feed:00000000000000000000', downloaderId: sab.data.id } });
    expect(expiredRef.status).toBe(410);
    const emptyQuery = await call<{ error: string }>('/api/search', { method: 'POST', body: { query: '   ' } });
    expect(emptyQuery.status).toBe(400);
    const unknownApi = await call<{ error: string }>('/api/nope');
    expect(unknownApi.status).toBe(404);

    assertNoSecrets(client.texts, dataDir);
  });

  it('uses Prowlarr to import indexers and to add a new indexer from its catalog', async () => {
    const client = await setup();
    const { call, ctx } = client;
    const dataDir = ctx.store.dataDir;

    const catalogBefore = await call<{ error: string }>('/api/prowlarr/catalog');
    expect(catalogBefore.status).toBe(400);
    expect(catalogBefore.data.error).toContain('Connect Prowlarr first');

    // A wrong key is rejected and not saved.
    const badConnect = await call<{ error: string }>('/api/prowlarr', { method: 'PUT', body: { url: `${stub.url}/api/v1`, apiKey: 'wrong-prowlarr-key' } });
    expect(badConnect.status).toBe(502);
    expect(badConnect.data.error).toMatch(/rejected the API key/);
    const configAfterBad = await call<ProwlarrConfigDto>('/api/prowlarr');
    expect(configAfterBad.data.configured).toBe(false);

    // Connect with the right key. The URL is normalized and the key is not returned.
    const connected = await call<ProwlarrConnectResponse>('/api/prowlarr', { method: 'PUT', body: { url: `${stub.url}/api/v1`, apiKey: PROWLARR_KEY } });
    expect(connected.status).toBe(200);
    expect(connected.data).toMatchObject({ ok: true, indexerCount: 3, config: { configured: true, url: stub.url, hasApiKey: true, apiKeyHint: '••••5678' } });
    expect(connected.text).not.toContain(PROWLARR_KEY);
    const authRequest = [...stub.requests].reverse().find((request) => request.url.pathname === '/api/v1/indexer');
    expect(authRequest?.headers['x-api-key']).toBe(PROWLARR_KEY);

    // List Prowlarr indexers.
    const listed = await call<ProwlarrIndexerDto[]>('/api/prowlarr/indexers');
    expect(listed.status).toBe(200);
    expect([...listed.data].sort((a, b) => a.id - b.id).map((item) => [item.id, item.enable, item.protocol, item.imported])).toEqual([
      [5, true, 'usenet', false],
      [6, true, 'torrent', false],
      [7, false, 'usenet', false],
    ]);

    // Import only the enabled Usenet indexer; repeat imports are skipped.
    const imported = await call<ProwlarrImportResultDto>('/api/prowlarr/import', { method: 'POST', body: { ids: [5] } });
    expect(imported.status).toBe(200);
    expect(imported.data.added).toHaveLength(1);
    expect(imported.data.added[0]).toMatchObject({ name: 'Prowlarr Geek', kind: 'prowlarr', prowlarrId: 5, apiPath: '/api/v1/indexer/5/newznab', baseUrl: stub.url, hasApiKey: true });
    expect(imported.text).not.toContain(PROWLARR_KEY);
    const again = await call<ProwlarrImportResultDto>('/api/prowlarr/import', { method: 'POST', body: { ids: [5] } });
    expect(again.data).toEqual({ added: [], skipped: 1 });
    const torrentImport = await call<{ error: string }>('/api/prowlarr/import', { method: 'POST', body: { ids: [6] } });
    expect(torrentImport.status).toBe(400);
    expect(torrentImport.data.error).toMatch(/not a Usenet indexer/);
    const disabledImport = await call<{ error: string }>('/api/prowlarr/import', { method: 'POST', body: { ids: [7] } });
    expect(disabledImport.status).toBe(400);
    expect(disabledImport.data.error).toMatch(/disabled in Prowlarr/);
    const listedAfter = await call<ProwlarrIndexerDto[]>('/api/prowlarr/indexers');
    expect(listedAfter.data.find((item) => item.id === 5)).toMatchObject({ imported: true });

    // Prowlarr-managed indexers cannot be edited directly.
    const managedEdit = await call<{ error: string }>(`/api/indexers/${imported.data.added[0]!.id}`, {
      method: 'PUT',
      body: { name: 'Prowlarr Geek', kind: 'newznab', baseUrl: stub.url, apiPath: '/api', apiKey: PROWLARR_KEY },
    });
    expect(managedEdit.status).toBe(400);
    expect(managedEdit.data.error).toMatch(/managed by Prowlarr/);

    // Catalog: flattened presets and Usenet-only.
    const catalog = await call<ProwlarrCatalogSummaryDto[]>('/api/prowlarr/catalog');
    expect(catalog.status).toBe(200);
    expect(catalog.data).toHaveLength(2);
    expect(catalog.data.map((item) => item.name).sort()).toEqual(['NZB.su', 'Newznab']);
    expect(catalog.text).not.toContain('Torrent Only');
    const newznabEntry = catalog.data.find((item) => item.name === 'Newznab')!;
    const nzbsuEntry = catalog.data.find((item) => item.name === 'NZB.su')!;

    const newznabDetail = await call<ProwlarrCatalogDetailDto>(`/api/prowlarr/catalog/${newznabEntry.id}`);
    expect(newznabDetail.status).toBe(200);
    expect(newznabDetail.data.fields.map((field) => field.name)).toEqual(['baseUrl', 'apiPath', 'apiKey', 'categories', 'additionalParameters']);
    expect(newznabDetail.data.fields.find((field) => field.name === 'categories')!.type).toBe('categories');

    const nzbsuDetail = await call<ProwlarrCatalogDetailDto>(`/api/prowlarr/catalog/${nzbsuEntry.id}`);
    expect(nzbsuDetail.status).toBe(200);
    expect(nzbsuDetail.data.description).toBe('NZB.su Usenet indexer');
    expect(nzbsuDetail.data.fields.map((field) => field.name)).toEqual(['baseUrl', 'apiKey', 'categories']);
    expect(nzbsuDetail.data.fields.find((field) => field.name === 'categories')!.selectOptions).toHaveLength(2);

    // Add an indexer through Prowlarr's catalog and import it into our feed at the same time.
    const added = await call<{ prowlarrId: number; name: string; indexer: IndexerDto }>('/api/prowlarr/indexers', {
      method: 'POST',
      body: {
        catalogId: newznabEntry.id,
        name: 'My Newznab',
        addToMyIndexers: true,
        fields: {
          baseUrl: `${stub.url}/`,
          apiPath: '/api',
          apiKey: NEWZNAB_KEY,
          categories: '5000, 5040',
          additionalParameters: '&x=1',
        },
      },
    });
    expect(added.status).toBe(201);
    expect(added.data).toMatchObject({ prowlarrId: 99, name: 'My Newznab', indexer: { name: 'My Newznab', kind: 'prowlarr', prowlarrId: 99 } });
    expect(added.text).not.toContain(NEWZNAB_KEY);
    expect(added.text).not.toContain(PROWLARR_KEY);

    // Check the exact payload sent to Prowlarr: coerced categories, app profile, tags, redirect and untouched defaults.
    const payload = mockState.lastProwlarrCreated!;
    expect(payload).toMatchObject({ name: 'My Newznab', enable: true, redirect: true, appProfileId: 1, priority: 25, tags: [], implementation: 'Newznab', configContract: 'NewznabSettings' });
    const sentFields = payload.fields as Array<{ name: string; value: unknown }>;
    expect(sentFields.find((field) => field.name === 'baseUrl')!.value).toBe(`${stub.url}/`);
    expect(sentFields.find((field) => field.name === 'apiPath')!.value).toBe('/api');
    expect(sentFields.find((field) => field.name === 'apiKey')!.value).toBe(NEWZNAB_KEY);
    expect(sentFields.find((field) => field.name === 'categories')!.value).toEqual([5000, 5040]);
    expect(sentFields.find((field) => field.name === 'additionalParameters')!.value).toBe('&x=1');
    expect(sentFields.find((field) => field.name === 'infoField')!.value).toBe('<b>Helpful</b> text');

    // Prowlarr validation errors are shown to the user.
    const broken = await call<{ error: string }>('/api/prowlarr/indexers', {
      method: 'POST',
      body: { catalogId: newznabEntry.id, name: 'Broken', addToMyIndexers: true, fields: { baseUrl: stub.url, apiKey: NEWZNAB_KEY } },
    });
    expect(broken.status).toBe(400);
    expect(broken.data.error).toContain('Unable to connect to indexer');
    expect(ctx.store.config.indexers.some((indexer) => indexer.name === 'Broken')).toBe(false);

    // Wrong catalog id.
    const badCatalog = await call<{ error: string }>(`/api/prowlarr/catalog/000000000000`);
    expect(badCatalog.status).toBe(404);

    // Refresh through Prowlarr's Newznab proxy for both the imported and new indexer.
    const refreshed = await call<RefreshResponse>('/api/refresh', { method: 'POST' });
    expect(refreshed.status).toBe(200);
    expect(refreshed.data.run.results.map((result) => [result.indexerName, result.ok, result.found, result.added])).toEqual([
      ['Prowlarr Geek', true, 2, 2],
      ['My Newznab', true, 2, 2],
    ]);
    expect(refreshed.data.status.prowlarr.configured).toBe(true);
    const feed = await call<FeedResponse>('/api/feed');
    expect(feed.data.items).toHaveLength(2);
    expect(feed.data.items[0]!.sourceCount).toBe(2);
    expect(feed.data.items[0]!.sources.every((source) => source.indexerKind === 'prowlarr')).toBe(true);
    expect(feed.text).not.toContain('apikey=');

    // Send an imported Prowlarr release to SABnzbd. The NZB is downloaded through Prowlarr's proxy.
    const sab = await call<DownloaderDto>('/api/downloaders', {
      method: 'POST',
      body: { name: 'SAB', type: 'sabnzbd', url: `${stub.url}/sab`, apiKey: SAB_KEY, category: 'movies' },
    });
    expect(sab.status).toBe(201);
    const send = await call<SendResponse>('/api/send', { method: 'POST', body: { ref: feed.data.items[0]!.sources[0]!.ref, downloaderId: sab.data.id } });
    expect(send.status).toBe(200);
    expect(send.data.record).toMatchObject({ status: 'sent', transfer: 'upload', indexerName: feed.data.items[0]!.sources[0]!.indexerName });
    const proxyDownload = stub.requests.find((request) => /^\/api\/v1\/indexer\/(5|99)\/download$/.test(request.url.pathname));
    expect(proxyDownload).toBeDefined();
    expect(proxyDownload!.url.searchParams.get('apikey')).toBe(PROWLARR_KEY);

    assertNoSecrets(client.texts, dataDir);
  });
});
