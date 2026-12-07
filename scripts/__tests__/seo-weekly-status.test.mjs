// @ts-check
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import {
  parseCliArgs,
  computeCatalogReadiness,
  compareGscArchives,
  parseGscPerformanceZip,
  probeLiveEndpoints,
  formatWeeklyStatusReport,
  runWeeklySeoStatus,
  HTML_BYTE_BUDGET,
} from '../seo-weekly-status.mjs';

/**
 * Minimal ZIP builder supporting data-descriptor flag 0x0808 + DEFLATE (method 8)
 * to mirror real Google Search Console performance export archives.
 * @param {Record<string, string>} files
 * @returns {Buffer}
 */
function buildMockGscZip(files) {
  /** @type {Buffer[]} */
  const localChunks = [];
  /** @type {Buffer[]} */
  const centralChunks = [];
  let offset = 0;
  const entries = Object.entries(files);

  for (const [name, content] of entries) {
    const nameBuf = Buffer.from(name, 'utf-8');
    const rawBuf = Buffer.from(content, 'utf-8');
    const compressed = deflateRawSync(rawBuf);

    // Local file header with flag 0x0808 (UTF-8 + data descriptor; sizes zeroed in local header)
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0808, 6);
    localHeader.writeUInt16LE(8, 8); // DEFLATE
    localHeader.writeUInt32LE(0, 14); // crc32 omitted in local header when bit 3 set
    localHeader.writeUInt32LE(0, 18); // compressedSize in Central Directory
    localHeader.writeUInt32LE(0, 22); // uncompressedSize in Central Directory
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const dataDescriptor = Buffer.alloc(16);
    dataDescriptor.writeUInt32LE(0x08074b50, 0);
    dataDescriptor.writeUInt32LE(0, 4);
    dataDescriptor.writeUInt32LE(compressed.length, 8);
    dataDescriptor.writeUInt32LE(rawBuf.length, 12);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0808, 8);
    centralHeader.writeUInt16LE(8, 10);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt32LE(offset, 42);

    localChunks.push(localHeader, nameBuf, compressed, dataDescriptor);
    centralChunks.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length + dataDescriptor.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}

describe('seo-weekly-status: parseCliArgs', () => {
  it('parses --offline, --json, and --reports-dir flags', () => {
    const parsed = parseCliArgs(['node', 'seo-weekly-status.mjs', '--offline', '--json', '--reports-dir', '/tmp/gsc']);
    assert.equal(parsed.offline, true);
    assert.equal(parsed.json, true);
    assert.equal(parsed.reportsDir, '/tmp/gsc');
  });
});

describe('seo-weekly-status: computeCatalogReadiness', () => {
  it('accurately classifies Tier-1 (score>=80 OR featured OR badge) vs Tier-2 (70-79) vs Tier-3 and EN/ZH parity', () => {
    const buildData = {
      generatedAt: '2026-12-07T00:00:00Z',
      tools: [
        // 1. Editor's Choice (96) + zh
        { slug: 'excalidraw-com', status: 'approved', isFeatured: true, badgeDisplayType: 'explicit' },
        // 2. Highly Recommended (84) + zh
        { slug: 'squoosh-app', status: 'approved', isFeatured: false, badgeDisplayType: 'none' },
        // 3. Score 75 promoted to Tier-1 via explicit badge + zh
        { slug: 'badged-utility', status: 'approved', isFeatured: false, badgeDisplayType: 'implicit' },
        // 4. Score 74 promoted to Tier-1 via featured + missing zh
        { slug: 'featured-utility', status: 'approved', isFeatured: true, badgeDisplayType: null },
        // 5. Pure Tier-2 (score 76, not featured, no badge) + zh
        { slug: 'capable-tool', status: 'approved', isFeatured: false, badgeDisplayType: 'none' },
        // 6. Tier-3 (<70, not featured, no badge) + zh
        { slug: 'emergency-tool', status: 'approved', isFeatured: false, badgeDisplayType: null },
        // 7. Pending tool (must be ignored)
        { slug: 'pending-tool', status: 'pending', isFeatured: false, badgeDisplayType: null },
      ],
    };

    const editorialData = {
      'excalidraw-com': { en: { productScore: { overall: 96 } }, zh: { productScore: { overall: 96 } } },
      'squoosh-app': { en: { productScore: { overall: 84 } }, zh: { productScore: { overall: 84 } } },
      'badged-utility': { en: { productScore: { overall: 75 } }, zh: { productScore: { overall: 75 } } },
      'featured-utility': { en: { productScore: { overall: 74 } } },
      'capable-tool': { en: { productScore: { overall: 76 } }, zh: { productScore: { overall: 76 } } },
      'emergency-tool': { en: { productScore: { overall: 65 } }, zh: { productScore: { overall: 65 } } },
    };

    const zhTranslations = {
      'excalidraw-com': { description: '白板工具', coreTask: '在线绘图' },
      'squoosh-app': { description: '图片压缩', coreTask: '压缩图片' },
      'badged-utility': { description: '徽章工具', coreTask: '格式转换' },
      'capable-tool': { description: '实用小工具', coreTask: '编码解码' },
      'emergency-tool': { description: '应急工具', coreTask: '临时处理' },
    };

    const readiness = computeCatalogReadiness({ buildData, editorialData, zhTranslations });

    assert.equal(readiness.available, true);
    assert.equal(readiness.totalApproved, 6);
    assert.equal(readiness.enCount, 6);
    assert.equal(readiness.zhCount, 5);
    assert.deepEqual(readiness.missingZhSlugs, ['featured-utility']);

    // Tier-1: excalidraw (96), squoosh (84), badged-utility (75+implicit), featured-utility (74+featured) = 4 tools
    assert.equal(readiness.tier1.total, 4);
    assert.equal(readiness.tier1.scoreGe90, 1);
    assert.equal(readiness.tier1.score80To89, 1);
    assert.equal(readiness.tier1.promotedViaFeaturedOrBadge, 2);
    assert.equal(readiness.tier1.enSitemapUrls, 4);
    assert.equal(readiness.tier1.zhSitemapUrls, 3); // featured-utility lacks zh
    assert.equal(readiness.tier1.totalToolSitemapUrls, 7);

    // Tier-2: capable-tool (76) = 1 tool (EN + ZH = 2 URLs)
    assert.equal(readiness.tier2.total, 1);
    assert.equal(readiness.tier2.totalToolSitemapUrls, 2);

    // Tier-3: emergency-tool (65) = 1 tool (EN + ZH = 2 URLs)
    assert.equal(readiness.tier3.total, 1);
    assert.equal(readiness.tier3.scoreLt70, 1);
    assert.equal(readiness.tier3.totalToolSitemapUrls, 2);

    // Sitemap comparison: current = 6 EN + 5 ZH = 11 URLs; Tier-1-only = 7 URLs (held back = 4)
    assert.equal(readiness.sitemapComparison.currentToolSitemapUrls, 11);
    assert.equal(readiness.sitemapComparison.tier1OnlyToolSitemapUrls, 7);
    assert.equal(readiness.sitemapComparison.heldBackUrlsIfTieredGateEnabled, 4);
  });
});

describe('seo-weekly-status: GSC performance ZIP comparison', () => {
  it('parses data-descriptor GSC zips and computes clicks, impressions, pages, and queries delta across two latest snapshots', () => {
    const tmpRoot = mkdtempSync(join(tmpdir(), 'seo-weekly-gsc-'));
    try {
      const dirOld = join(tmpRoot, 'gsc-2026-11-11');
      const dirPrev = join(tmpRoot, 'gsc-2026-12-01');
      const dirCurr = join(tmpRoot, 'gsc-2026-12-07');
      mkdirSync(dirOld);
      mkdirSync(dirPrev);
      mkdirSync(dirCurr);

      // Older snapshot (should be ignored in favor of 12-01 and 12-07)
      writeFileSync(
        join(dirOld, 'nologin-tools-performance.zip'),
        buildMockGscZip({ '图表.csv': '日期,点击次数,展示,点击率,排名\n2026-11-01,1,10,10%,5\n' })
      );

      // Dec 1 baseline
      writeFileSync(
        join(dirPrev, 'nologin-tools-performance.zip'),
        buildMockGscZip({
          '图表.csv': [
            '日期,点击次数,展示,点击率,排名',
            '2026-11-29,3,100,3%,20',
            '2026-11-30,10,258,3.88%,26.73',
          ].join('\n'),
          '网页.csv': [
            '排名靠前的网页,点击次数,展示,点击率,排名',
            'https://nologin.tools/,13,349,3.72%,25.1',
          ].join('\n'),
          '查询数.csv': [
            '热门查询,点击次数,展示,点击率,排名',
            'nologin.tools,6,8,75%,1',
            'no sign up,0,13,0%,61',
          ].join('\n'),
        })
      );
      writeFileSync(
        join(dirPrev, 'nologintools-org-performance.zip'),
        buildMockGscZip({
          '图表.csv': '日期,点击次数,展示,点击率,排名\n2026-11-30,30,1500,2%,8.0\n',
          '网页.csv': '排名靠前的网页,点击次数,展示,点击率,排名\nhttps://nologintools.org/,30,1500,2%,8.0\n',
          '查询数.csv': '热门查询,点击次数,展示,点击率,排名\nno login,1,540,0.19%,7.1\n',
        })
      );

      // Dec 7 current
      writeFileSync(
        join(dirCurr, 'nologin-tools-performance.zip'),
        buildMockGscZip({
          '图表.csv': [
            '日期,点击次数,展示,点击率,排名',
            '2026-11-29,3,100,3%,20',
            '2026-11-30,10,258,3.88%,26.73',
            '2026-12-04,0,48,0%,26.0',
          ].join('\n'),
          '网页.csv': [
            '排名靠前的网页,点击次数,展示,点击率,排名',
            'https://nologin.tools/,13,397,3.27%,25.67',
            'https://nologin.tools/zh,0,32,0%,2.88',
          ].join('\n'),
          '查询数.csv': [
            '热门查询,点击次数,展示,点击率,排名',
            'no sign up,0,15,0%,60.73',
            'nologin.tools,6,8,75%,1',
          ].join('\n'),
        })
      );
      writeFileSync(
        join(dirCurr, 'nologintools-org-performance.zip'),
        buildMockGscZip({
          '图表.csv': '日期,点击次数,展示,点击率,排名\n2026-12-04,33,1737,1.9%,8.09\n',
          '网页.csv': '排名靠前的网页,点击次数,展示,点击率,排名\nhttps://nologintools.org/,33,1737,1.9%,8.09\n',
          '查询数.csv': '热门查询,点击次数,展示,点击率,排名\nno login,1,561,0.18%,7.19\n',
        })
      );

      const gsc = compareGscArchives(tmpRoot);
      assert.equal(gsc.available, true);
      assert.equal(gsc.previousSnapshot, 'gsc-2026-12-01');
      assert.equal(gsc.currentSnapshot, 'gsc-2026-12-07');

      const mainProp = gsc.properties.nologinTools;
      assert.equal(mainProp.current.clicks, 13);
      assert.equal(mainProp.current.impressions, 406);
      assert.equal(mainProp.delta.clicks, 0);
      assert.equal(mainProp.delta.impressions, 48);
      assert.equal(mainProp.topPagesDelta[0].key, 'https://nologin.tools/');
      assert.equal(mainProp.topPagesDelta[0].impressionsDelta, 48);
      assert.equal(mainProp.topPagesDelta[1].key, 'https://nologin.tools/zh');
      assert.equal(mainProp.topPagesDelta[1].isNew, true);
      assert.equal(mainProp.topQueriesDelta[0].key, 'no sign up');
      assert.equal(mainProp.topQueriesDelta[0].impressionsDelta, 2);

      const orgProp = gsc.properties.nologintoolsOrg;
      assert.equal(orgProp.delta.clicks, 3);
      assert.equal(orgProp.delta.impressions, 237);
    } finally {
      rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('also supports English GSC CSV headers cleanly', () => {
    const zipBuf = buildMockGscZip({
      'Chart.csv': 'Date,Clicks,Impressions,CTR,Position\n2026-12-01,5,100,5%,4.2\n',
      'Queries.csv': 'Top queries,Clicks,Impressions,CTR,Position\n"no login, free",5,100,5%,4.2\n',
      'Pages.csv': 'Top pages,Clicks,Impressions,CTR,Position\nhttps://nologin.tools/,5,100,5%,4.2\n',
    });
    const parsed = parseGscPerformanceZip(zipBuf);
    assert.equal(parsed.clicks, 5);
    assert.equal(parsed.impressions, 100);
    assert.equal(parsed.topQueries[0].key, 'no login, free');
  });
});

describe('seo-weekly-status: probeLiveEndpoints & offline runner', () => {
  it('verifies sitemap index + 4 child sitemaps, <350KB HTML budget, X-Edge-Cache MISS->HIT, and www.nologintools.org 301', async () => {
    let homeHits = 0;

    /** @type {typeof fetch} */
    const mockFetch = async (input) => {
      const url = String(input);
      if (url === 'https://nologin.tools/sitemap.xml') {
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>
          <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
            <sitemap><loc>https://nologin.tools/sitemap-hubs.xml</loc></sitemap>
            <sitemap><loc>https://nologin.tools/sitemap-blog.xml</loc></sitemap>
            <sitemap><loc>https://nologin.tools/sitemap-tools-en.xml</loc></sitemap>
            <sitemap><loc>https://nologin.tools/sitemap-tools-zh.xml</loc></sitemap>
          </sitemapindex>`,
          { status: 200 }
        );
      }
      if (url.endsWith('/sitemap-hubs.xml')) {
        return new Response('<urlset><url><loc>https://nologin.tools/</loc></url><url><loc>https://nologin.tools/lab</loc></url></urlset>', { status: 200 });
      }
      if (url.endsWith('/sitemap-blog.xml')) {
        return new Response('<urlset><url><loc>https://nologin.tools/blog</loc></url></urlset>', { status: 200 });
      }
      if (url.endsWith('/sitemap-tools-en.xml')) {
        return new Response('<urlset><url><loc>https://nologin.tools/tool/excalidraw-com</loc></url></urlset>', { status: 200 });
      }
      if (url.endsWith('/sitemap-tools-zh.xml')) {
        return new Response('<urlset><url><loc>https://nologin.tools/zh/tool/excalidraw-com</loc></url></urlset>', { status: 200 });
      }
      if (url === 'https://nologin.tools/') {
        homeHits++;
        return new Response('<!doctype html><html><body>nologin.tools</body></html>', {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'X-Edge-Cache': homeHits === 1 ? 'MISS' : 'HIT',
          },
        });
      }
      if (url === 'https://www.nologintools.org/') {
        return new Response(null, {
          status: 301,
          headers: { Location: 'https://nologintools.org/' },
        });
      }
      return new Response('Not Found', { status: 404 });
    };

    const live = await probeLiveEndpoints({ fetchImpl: mockFetch, cacheWarmDelayMs: 0 });
    assert.equal(live.sitemaps.indexStatus, 200);
    assert.equal(live.sitemaps.childCount, 4);
    assert.equal(live.sitemaps.allExpectedChildrenPresent, true);
    assert.equal(live.sitemaps.totalUrls, 5);

    assert.ok(live.homepage.htmlBytes < HTML_BYTE_BUDGET);
    assert.equal(live.homepage.byteBudgetOk, true);
    assert.equal(live.homepage.edgeCacheTransition, 'MISS -> HIT');
    assert.equal(live.homepage.edgeCacheOk, true);

    assert.equal(live.orgCanonicalRedirect.status, 301);
    assert.equal(live.orgCanonicalRedirect.location, 'https://nologintools.org/');
    assert.equal(live.orgCanonicalRedirect.ok, true);
  });

  it('runs end-to-end in --offline mode without calling fetch and formats markdown summary', async () => {
    let fetchCalled = false;
    const report = await runWeeklySeoStatus({
      offline: true,
      fetchImpl: async () => {
        fetchCalled = true;
        throw new Error('Should not fetch in offline mode');
      },
    });

    assert.equal(fetchCalled, false);
    assert.equal(report.offline, true);
    assert.equal(report.live, null);
    if (report.catalog.available) {
      assert.ok(report.catalog.totalApproved > 0);
      if (report.catalog.totalApproved >= 500) {
        assert.ok(report.catalog.totalApproved >= 580, `Expected 580+ approved tools, found ${report.catalog.totalApproved}`);
      }
    }

    const md = formatWeeklyStatusReport(report);
    assert.ok(md.includes('## 1. Catalog & Sitemap Tiered-Gate Readiness'));
    if (report.catalog.available) {
      assert.ok(md.includes('Tier-1 Priority Tools'));
    }
    assert.ok(md.includes('Skipped (`--offline` mode).'));
  });
});
