import { describe, expect, it } from 'vitest';
import { AppError } from '../server/errors';
import { buildIndexerQueryUrl, findNewznabError, parseNewznab } from '../server/newznab';
import { groupEntries, type GroupEntry } from '../server/feed';
import { nzbFilename, assertNzbBytes } from '../server/nzb';
import { buildCatalogEntries } from '../server/prowlarr';
import { normalizeBaseUrl, normalizeApiPath } from '../server/net';

const FEED_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:newznab="http://newznab.com/DTD/2010/feeds/attributes/">
  <channel>
    <title>Test Indexer</title>
    <item>
      <title>Dune.Part.Two.2024.2160p.UHD.BluRay.x265-GRP</title>
      <guid isPermaLink="false">dune-1</guid>
      <link>https://indexer.example/api?t=get&amp;id=dune-1&amp;apikey=SECRET</link>
      <pubDate>Sat, 19 Dec 2026 12:00:00 +0000</pubDate>
      <category>Movies &gt; UHD</category>
      <enclosure url="https://indexer.example/api?t=get&amp;id=dune-1&amp;apikey=SECRET" length="1234" type="application/x-nzb" />
      <newznab:attr name="category" value="2045" />
      <newznab:attr name="size" value="64424509440" />
      <newznab:attr name="grabs" value="42" />
      <newznab:attr name="poster" value="poster@example.com" />
    </item>
    <item>
      <title>Ubuntu 24.04 LTS Desktop amd64</title>
      <guid isPermaLink="false">ubuntu-1</guid>
      <link>https://indexer.example/api?t=get&amp;id=ubuntu-1&amp;apikey=SECRET</link>
      <pubDate>Fri, 18 Dec 2026 08:30:00 +0000</pubDate>
      <enclosure url="/api?t=get&amp;id=ubuntu-1&amp;apikey=SECRET" length="6000000000" type="application/x-nzb" />
      <newznab:attr name="category" value="4020" />
      <newznab:attr name="grabs" value="7" />
    </item>
  </channel>
</rss>`;

describe('Newznab parser', () => {
  it('parses titles, attributes, dates and relative download URLs', () => {
    const result = parseNewznab(FEED_XML, 'https://indexer.example/api?t=search&apikey=SECRET');
    expect(result.releases).toHaveLength(2);
    const dune = result.releases[0]!;
    expect(dune.title).toBe('Dune.Part.Two.2024.2160p.UHD.BluRay.x265-GRP');
    expect(dune.guid).toBe('dune-1');
    expect(dune.downloadUrl).toBe('https://indexer.example/api?t=get&id=dune-1&apikey=SECRET');
    expect(dune.publishedAt).toBe('2026-12-19T12:00:00.000Z');
    expect(dune.categoryIds).toEqual([2045]);
    expect(dune.categoryLabel).toBe('Movies > UHD');
    expect(dune.sizeBytes).toBe(64424509440);
    expect(dune.grabs).toBe(42);
    expect(dune.poster).toBe('poster@example.com');
    expect(dune.detailsUrl).toBeNull();

    const ubuntu = result.releases[1]!;
    expect(ubuntu.downloadUrl).toBe('https://indexer.example/api?t=get&id=ubuntu-1&apikey=SECRET');
    expect(ubuntu.categoryIds).toEqual([4020]);
    expect(ubuntu.sizeBytes).toBe(6000000000);
  });

  it('turns a Newznab error document into a clear error', () => {
    let caught: unknown;
    try {
      parseNewznab('<?xml version="1.0"?><error code="100" description="Incorrect user credentials"/>', 'https://indexer.example/api');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).message).toBe('Indexer error (code 100): Incorrect user credentials');
    expect(findNewznabError('<error code="101" description="Account expired"/>')).toEqual({ code: '101', description: 'Account expired' });
  });

  it('rejects HTML pages with an API path hint', () => {
    expect(() => parseNewznab('<!DOCTYPE html><html><body>Login</body></html>', 'https://indexer.example/api')).toThrow(/web page instead of Newznab XML/);
  });

  it('parses JSON Newznab responses as a fallback', () => {
    const body = JSON.stringify({
      channel: {
        response: { offset: 0, total: 1 },
        item: [
          {
            title: 'JSON.Release.2026',
            guid: 'json-1',
            link: 'https://indexer.example/api?t=get&id=json-1&apikey=SECRET',
            pubDate: '2026-12-19T10:00:00Z',
            category: [{ '@id': '5040', '@name': 'TV' }],
            attr: [
              { name: 'size', value: '12345' },
              { name: 'grabs', value: '4' },
            ],
          },
        ],
      },
    });
    const result = parseNewznab(body, 'https://indexer.example/api');
    expect(result.total).toBe(1);
    expect(result.releases[0]).toMatchObject({ title: 'JSON.Release.2026', sizeBytes: 12345, grabs: 4, categoryIds: [5040] });
    expect(() => parseNewznab('{"error":{"code":"100","description":"Bad key"}}', 'https://x')).toThrow(/Bad key/);
  });

  it('accepts caps responses for connection tests', () => {
    expect(parseNewznab('<caps><server title="Test"/></caps>', 'https://indexer.example/api?t=caps')).toEqual({ releases: [], total: null });
  });
});

describe('Newznab query builder', () => {
  const indexer = {
    baseUrl: 'https://indexer.example',
    apiPath: '/api',
    apiKey: 'KEY123',
    categories: [2000, 5000],
    feedQuery: '',
  };

  it('builds a feed URL without q and with configured categories', () => {
    const url = new URL(buildIndexerQueryUrl(indexer, { limit: 50 }));
    expect(url.pathname).toBe('/api');
    expect(url.searchParams.get('t')).toBe('search');
    expect(url.searchParams.get('apikey')).toBe('KEY123');
    expect(url.searchParams.get('extended')).toBe('1');
    expect(url.searchParams.get('cat')).toBe('2000,5000');
    expect(url.searchParams.has('q')).toBe(false);
  });

  it('uses a feed query when configured and lets a search override it and category', () => {
    const feed = new URL(buildIndexerQueryUrl({ ...indexer, feedQuery: 'daily' }, {}));
    expect(feed.searchParams.get('q')).toBe('daily');
    const search = new URL(buildIndexerQueryUrl(indexer, { q: 'dune part two', category: 2000, limit: 20 }));
    expect(search.searchParams.get('q')).toBe('dune part two');
    expect(search.searchParams.get('cat')).toBe('2000');
    expect(search.searchParams.get('limit')).toBe('20');
  });
});

describe('Feed grouping', () => {
  const make = (overrides: Partial<GroupEntry>): GroupEntry => ({
    ref: 'feed:a',
    indexerId: 'i1',
    indexerName: 'Indexer One',
    indexerKind: 'newznab',
    title: 'Dune.Part.Two.2024.2160p.UHD.BluRay.x265-GRP',
    publishedAt: '2026-12-19T12:00:00.000Z',
    firstSeenAt: '2026-12-20T10:00:00.000Z',
    categoryIds: [2045],
    categoryLabel: 'Movies > UHD',
    sizeBytes: 1000,
    grabs: 5,
    ...overrides,
  });

  it('merges the same release from multiple indexers and picks the best source first', () => {
    const items = groupEntries(
      [
        make({ ref: 'feed:1', indexerId: 'i1', indexerName: 'One', grabs: 2, sizeBytes: 900 }),
        make({ ref: 'feed:2', indexerId: 'i2', indexerName: 'Two', title: 'Dune Part Two 2024 2160p UHD BluRay x265-GRP', grabs: 20, sizeBytes: 1200 }),
      ],
      '2026-12-20T09:59:00.000Z',
      '2026-12-20T10:05:00.000Z',
    );
    expect(items).toHaveLength(1);
    const item = items[0]!;
    expect(item.sourceCount).toBe(2);
    expect(item.sources.map((source) => source.ref)).toEqual(['feed:2', 'feed:1']);
    expect(item.sizeBytes).toBe(1200);
    expect(item.grabs).toBe(20);
    expect(item.bucketId).toBe(2000);
    expect(item.bucketLabel).toBe('Movies');
    expect(item.categoryLabel).toBe('Movies · UHD');
    expect(item.isNew).toBe(true);
  });

  it('marks items as old when they were first seen before the latest refresh', () => {
    const items = groupEntries([make({ firstSeenAt: '2026-12-20T09:00:00.000Z' })], '2026-12-20T09:59:00.000Z', '2026-12-20T10:05:00.000Z');
    expect(items[0]!.isNew).toBe(false);
  });
});

describe('Helpers', () => {
  it('normalizes URLs and API paths', () => {
    expect(normalizeBaseUrl('localhost:9696/', 'Prowlarr URL', ['/api/v1', '/api'])).toBe('http://localhost:9696');
    expect(normalizeBaseUrl('http://host:8080/sabnzbd/api', 'URL', ['/api'])).toBe('http://host:8080/sabnzbd');
    expect(normalizeApiPath('api/', '/api')).toBe('/api');
    expect(() => normalizeBaseUrl('ftp://host', 'URL')).toThrow(/http/);
    expect(() => normalizeBaseUrl('http://user:pass@host', 'URL')).toThrow(/username or password/);
  });

  it('makes safe NZB filenames and validates NZB bytes', () => {
    expect(nzbFilename('Dune: Part/Two? <2024>')).toBe('Dune Part Two 2024.nzb');
    expect(nzbFilename('...')).toBe('release.nzb');
    assertNzbBytes(Buffer.from('<?xml version="1.0"?><nzb xmlns="http://www.newzbin.com/DTD/2003/nzb"></nzb>'));
    expect(() => assertNzbBytes(Buffer.from('<html><body>Login</body></html>'))).toThrow(/web page instead of an NZB/);
    expect(() => assertNzbBytes(Buffer.from('<error code="300" description="No such release"/>'))).toThrow(/No such release/);
  });

  it('flattens Prowlarr catalog presets and keeps only Usenet indexers', () => {
    const entries = buildCatalogEntries([
      { name: 'Newznab', implementation: 'Newznab', protocol: 'usenet', fields: [{ name: 'baseUrl', type: 'textbox', value: '' }] },
      {
        name: 'Cardigann',
        implementation: 'Cardigann',
        protocol: 'torrent',
        presets: [
          { name: 'NZB.su', definitionName: 'nzbsu', implementation: 'Cardigann', protocol: 'usenet', fields: [] },
          { name: 'Torrent Only', implementation: 'Cardigann', protocol: 'torrent', fields: [] },
        ],
      },
    ]);
    expect(entries.map((entry) => entry.summary.name)).toEqual(['Newznab', 'NZB.su']);
    expect(entries[1]!.template.definitionName).toBe('nzbsu');
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(2);
  });
});
