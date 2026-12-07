#!/usr/bin/env node
// @ts-check
/**
 * Weekly SEO, Catalog Tiered-Gate Readiness & GSC Longitudinal Status CLI.
 *
 * Read-only operational checkpoint monitor for nologin.tools & NoLoginTools.org:
 * 1. Catalog & Sitemap Tiered-Gate Readiness (build-data.json + tool-editorial.json + translations/zh.json):
 *    - Total approved tools, EN/ZH translation & editorial parity
 *    - Exact breakdown of Tier-1 Priority Tools (CADES score >= 80 OR featured OR explicit/implicit badge)
 *      vs Tier-2 (70–79) vs Tier-3 (<70 / unscored) and resulting tool sitemap URL counts.
 * 2. GSC Longitudinal Archive Delta (two latest reports/gsc-YYYY-MM-DD/ snapshots on disk):
 *    - Compares nologin-tools-performance.zip & nologintools-org-performance.zip
 *      (clicks, impressions, CTR, weighted avg position, top pages & top queries delta).
 * 3. Live Edge & Sitemap Probe (unless --offline):
 *    - https://nologin.tools/sitemap.xml + 4 child sitemaps URL counts
 *    - https://nologin.tools/ HTML byte budget (<350KB) & X-Edge-Cache MISS -> HIT verification
 *    - https://www.nologintools.org/ 1-hop 301 -> https://nologintools.org/
 *
 * Usage:
 *   node scripts/seo-weekly-status.mjs [--offline] [--json] [--reports-dir <path>]
 */

import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

export const HTML_BYTE_BUDGET = 350 * 1024; // 350 KB
export const EXPECTED_CHILD_SITEMAPS = [
  'sitemap-hubs.xml',
  'sitemap-blog.xml',
  'sitemap-tools-en.xml',
  'sitemap-tools-zh.xml',
];

/**
 * Parse CLI flags.
 * @param {string[]} [argv]
 */
export function parseCliArgs(argv = process.argv) {
  const args = argv.slice(2);
  let offline = false;
  let json = false;
  let reportsDir = resolve(ROOT, 'reports');

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--offline') {
      offline = true;
    } else if (arg === '--json') {
      json = true;
    } else if (arg === '--reports-dir' && args[i + 1]) {
      reportsDir = resolve(args[++i]);
    }
  }

  return { offline, json, reportsDir };
}

// ---------------------------------------------------------------------------
// 1. Catalog & Sitemap Tiered-Gate Readiness
// ---------------------------------------------------------------------------

/**
 * Check whether a zh translation record qualifies as localized tool content
 * (matches hasLocalizedToolContent in src/lib/tool-seo.mjs).
 * @param {Record<string, any> | undefined | null} zhEntry
 * @returns {boolean}
 */
function hasZhTranslation(zhEntry) {
  return Boolean(
    zhEntry &&
      typeof zhEntry.description === 'string' &&
      zhEntry.description.trim() &&
      typeof zhEntry.coreTask === 'string' &&
      zhEntry.coreTask.trim()
  );
}

/**
 * Compute Catalog & Sitemap Tiered-Gate Readiness from parsed JSON datasets.
 * @param {{
 *   buildData: { tools?: Array<Record<string, any>>, generatedAt?: string } | null,
 *   editorialData: Record<string, Record<string, any>>,
 *   zhTranslations: Record<string, Record<string, any>>,
 * }} params
 */
export function computeCatalogReadiness({ buildData, editorialData, zhTranslations }) {
  if (!buildData || !Array.isArray(buildData.tools)) {
    return {
      available: false,
      generatedAt: null,
      totalApproved: 0,
      enCount: 0,
      zhCount: 0,
      enZhParityPct: 0,
      missingZhSlugs: /** @type {string[]} */ ([]),
      editorialEnCount: 0,
      editorialZhCount: 0,
      tier1: {
        total: 0,
        scoreGe90: 0,
        score80To89: 0,
        promotedViaFeaturedOrBadge: 0,
        featuredTotal: 0,
        badgeVerifiedTotal: 0,
        enSitemapUrls: 0,
        zhSitemapUrls: 0,
        totalToolSitemapUrls: 0,
      },
      tier2: {
        total: 0,
        enSitemapUrls: 0,
        zhSitemapUrls: 0,
        totalToolSitemapUrls: 0,
      },
      tier3: {
        total: 0,
        scoreLt70: 0,
        unscored: 0,
        enSitemapUrls: 0,
        zhSitemapUrls: 0,
        totalToolSitemapUrls: 0,
      },
      sitemapComparison: {
        currentToolSitemapUrls: 0,
        tier1OnlyToolSitemapUrls: 0,
        heldBackUrlsIfTieredGateEnabled: 0,
        reductionPct: 0,
      },
    };
  }

  const approvedTools = buildData.tools.filter((t) => t.status === 'approved');
  const totalApproved = approvedTools.length;

  let zhCount = 0;
  /** @type {string[]} */
  const missingZhSlugs = [];
  let editorialEnCount = 0;
  let editorialZhCount = 0;

  let tier1Total = 0;
  let tier1ScoreGe90 = 0;
  let tier1Score80To89 = 0;
  let tier1Promoted = 0;
  let featuredTotal = 0;
  let badgeVerifiedTotal = 0;
  let tier1ZhUrls = 0;

  let tier2Total = 0;
  let tier2ZhUrls = 0;

  let tier3Total = 0;
  let tier3Lt70 = 0;
  let tier3Unscored = 0;
  let tier3ZhUrls = 0;

  for (const tool of approvedTools) {
    const slug = tool.slug;
    const hasZh = hasZhTranslation(zhTranslations[slug]);
    if (hasZh) {
      zhCount++;
    } else {
      missingZhSlugs.push(slug);
    }

    const edEntry = editorialData[slug];
    if (edEntry?.en) editorialEnCount++;
    if (edEntry?.zh) editorialZhCount++;

    const rawScore = edEntry?.en?.productScore?.overall;
    const score = typeof rawScore === 'number' && Number.isFinite(rawScore) ? rawScore : null;
    const isFeatured = Boolean(tool.isFeatured);
    const hasBadge = tool.badgeDisplayType === 'explicit' || tool.badgeDisplayType === 'implicit';

    if (isFeatured) featuredTotal++;
    if (hasBadge) badgeVerifiedTotal++;

    const isScoreGe80 = score !== null && score >= 80;
    const isTier1 = isScoreGe80 || isFeatured || hasBadge;

    if (isTier1) {
      tier1Total++;
      if (hasZh) tier1ZhUrls++;
      if (score !== null && score >= 90) {
        tier1ScoreGe90++;
      } else if (score !== null && score >= 80) {
        tier1Score80To89++;
      } else {
        tier1Promoted++;
      }
    } else if (score !== null && score >= 70 && score < 80) {
      tier2Total++;
      if (hasZh) tier2ZhUrls++;
    } else {
      tier3Total++;
      if (hasZh) tier3ZhUrls++;
      if (score === null) {
        tier3Unscored++;
      } else {
        tier3Lt70++;
      }
    }
  }

  const currentToolSitemapUrls = totalApproved + zhCount;
  const tier1OnlyToolSitemapUrls = tier1Total + tier1ZhUrls;
  const heldBackUrls = currentToolSitemapUrls - tier1OnlyToolSitemapUrls;
  const reductionPct =
    currentToolSitemapUrls > 0
      ? Number(((heldBackUrls * 100) / currentToolSitemapUrls).toFixed(1))
      : 0;
  const enZhParityPct =
    totalApproved > 0 ? Number(((zhCount * 100) / totalApproved).toFixed(1)) : 0;

  return {
    available: true,
    generatedAt: buildData.generatedAt || null,
    totalApproved,
    enCount: totalApproved,
    zhCount,
    enZhParityPct,
    missingZhSlugs,
    editorialEnCount,
    editorialZhCount,
    tier1: {
      total: tier1Total,
      scoreGe90: tier1ScoreGe90,
      score80To89: tier1Score80To89,
      promotedViaFeaturedOrBadge: tier1Promoted,
      featuredTotal,
      badgeVerifiedTotal,
      enSitemapUrls: tier1Total,
      zhSitemapUrls: tier1ZhUrls,
      totalToolSitemapUrls: tier1OnlyToolSitemapUrls,
    },
    tier2: {
      total: tier2Total,
      enSitemapUrls: tier2Total,
      zhSitemapUrls: tier2ZhUrls,
      totalToolSitemapUrls: tier2Total + tier2ZhUrls,
    },
    tier3: {
      total: tier3Total,
      scoreLt70: tier3Lt70,
      unscored: tier3Unscored,
      enSitemapUrls: tier3Total,
      zhSitemapUrls: tier3ZhUrls,
      totalToolSitemapUrls: tier3Total + tier3ZhUrls,
    },
    sitemapComparison: {
      currentToolSitemapUrls,
      tier1OnlyToolSitemapUrls,
      heldBackUrlsIfTieredGateEnabled: heldBackUrls,
      reductionPct,
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Pure Node.js ZIP + GSC Performance Archive Parser & Delta Comparator
// ---------------------------------------------------------------------------

/**
 * Extract all file entries from a standard ZIP buffer via its Central Directory.
 * Supports STORE (method 0) and DEFLATE (method 8) as well as data-descriptor bit 0x0008.
 * @param {Buffer} buf
 * @returns {Array<{ name: string, text: string }>}
 */
export function readZipTextEntries(buf) {
  // Locate End of Central Directory (EOCD: 0x06054b50) searching backwards
  let eocdOffset = -1;
  const minOffset = Math.max(0, buf.length - 65558);
  for (let i = buf.length - 22; i >= minOffset; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory signature not found');
  }

  const totalEntries = buf.readUInt16LE(eocdOffset + 10);
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);

  /** @type {Array<{ name: string, text: string }>} */
  const entries = [];
  let ptr = cdOffset;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > buf.length || buf.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Invalid ZIP archive: Central Directory entry signature mismatch');
    }
    const method = buf.readUInt16LE(ptr + 10);
    const compressedSize = buf.readUInt32LE(ptr + 20);
    const fileNameLen = buf.readUInt16LE(ptr + 28);
    const extraLen = buf.readUInt16LE(ptr + 30);
    const commentLen = buf.readUInt16LE(ptr + 32);
    const localHeaderOffset = buf.readUInt32LE(ptr + 42);

    const name = buf.subarray(ptr + 46, ptr + 46 + fileNameLen).toString('utf-8');
    ptr += 46 + fileNameLen + extraLen + commentLen;

    if (name.endsWith('/')) continue;

    if (localHeaderOffset + 30 > buf.length || buf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP archive: Local file header mismatch for ${name}`);
    }
    const localNameLen = buf.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const rawSlice = buf.subarray(dataStart, dataStart + compressedSize);

    let uncompressed;
    if (method === 0) {
      uncompressed = rawSlice;
    } else if (method === 8) {
      uncompressed = inflateRawSync(rawSlice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method} in ${name}`);
    }

    entries.push({
      name,
      text: uncompressed.toString('utf-8').replace(/^\uFEFF/, ''),
    });
  }

  return entries;
}

/**
 * Parse a single CSV line handling RFC 4180 double-quoted fields.
 * @param {string} line
 * @returns {string[]}
 */
export function parseCsvLine(line) {
  /** @type {string[]} */
  const fields = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

/**
 * Parse a GSC performance ZIP buffer into structured summary + top pages + top queries.
 * Identifies CSV sheets by header column (supports both Chinese and English GSC exports).
 * @param {Buffer} zipBuffer
 */
export function parseGscPerformanceZip(zipBuffer) {
  const entries = readZipTextEntries(zipBuffer);

  let totalClicks = 0;
  let totalImpressions = 0;
  let weightedPosSum = 0;
  let minDate = null;
  let maxDate = null;
  /** @type {Array<{ key: string, clicks: number, impressions: number, ctrPct: number, position: number }>} */
  const queries = [];
  /** @type {Array<{ key: string, clicks: number, impressions: number, ctrPct: number, position: number }>} */
  const pages = [];

  for (const entry of entries) {
    const lines = entry.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) continue;

    const header = parseCsvLine(lines[0]);
    const firstCol = (header[0] || '').trim();

    if (firstCol === '日期' || /^date$/i.test(firstCol)) {
      for (const rowLine of lines.slice(1)) {
        const cols = parseCsvLine(rowLine);
        if (cols.length < 5) continue;
        const dateStr = cols[0].trim();
        const clicks = Number(cols[1]) || 0;
        const impressions = Number(cols[2]) || 0;
        const position = Number(cols[4]) || 0;
        totalClicks += clicks;
        totalImpressions += impressions;
        weightedPosSum += impressions * position;
        if (!minDate || dateStr < minDate) minDate = dateStr;
        if (!maxDate || dateStr > maxDate) maxDate = dateStr;
      }
    } else if (firstCol === '热门查询' || /^top queries$/i.test(firstCol)) {
      for (const rowLine of lines.slice(1)) {
        const cols = parseCsvLine(rowLine);
        if (cols.length < 5) continue;
        queries.push({
          key: cols[0].trim(),
          clicks: Number(cols[1]) || 0,
          impressions: Number(cols[2]) || 0,
          ctrPct: Number(String(cols[3]).replace('%', '')) || 0,
          position: Number(cols[4]) || 0,
        });
      }
    } else if (firstCol === '排名靠前的网页' || /^top pages$/i.test(firstCol)) {
      for (const rowLine of lines.slice(1)) {
        const cols = parseCsvLine(rowLine);
        if (cols.length < 5) continue;
        pages.push({
          key: cols[0].trim(),
          clicks: Number(cols[1]) || 0,
          impressions: Number(cols[2]) || 0,
          ctrPct: Number(String(cols[3]).replace('%', '')) || 0,
          position: Number(cols[4]) || 0,
        });
      }
    }
  }

  const ctrPct =
    totalImpressions > 0 ? Number(((totalClicks * 100) / totalImpressions).toFixed(2)) : 0;
  const avgPosition =
    totalImpressions > 0 ? Number((weightedPosSum / totalImpressions).toFixed(2)) : 0;

  queries.sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks);
  pages.sort((a, b) => b.impressions - a.impressions || b.clicks - a.clicks);

  return {
    dateRange: minDate && maxDate ? { start: minDate, end: maxDate } : null,
    clicks: totalClicks,
    impressions: totalImpressions,
    ctrPct,
    avgPosition,
    queryCount: queries.length,
    pageCount: pages.length,
    topQueries: queries,
    topPages: pages,
  };
}

/**
 * Compute item-level delta between previous and current GSC ranked rows (pages or queries).
 * @param {Array<{ key: string, clicks: number, impressions: number, ctrPct: number, position: number }>} prevRows
 * @param {Array<{ key: string, clicks: number, impressions: number, ctrPct: number, position: number }>} currRows
 * @param {number} [limit]
 */
function computeRankedDelta(prevRows, currRows, limit = 5) {
  const prevMap = new Map(prevRows.map((r) => [r.key, r]));
  return currRows.slice(0, limit).map((curr) => {
    const prev = prevMap.get(curr.key);
    return {
      key: curr.key,
      clicks: curr.clicks,
      clicksDelta: curr.clicks - (prev?.clicks ?? 0),
      impressions: curr.impressions,
      impressionsDelta: curr.impressions - (prev?.impressions ?? 0),
      ctrPct: curr.ctrPct,
      position: curr.position,
      positionDelta: prev ? Number((curr.position - prev.position).toFixed(2)) : null,
      isNew: !prev,
    };
  });
}

/**
 * Discover and compare the two latest `reports/gsc-YYYY-MM-DD/` directories on disk.
 * @param {string} reportsDir
 */
export function compareGscArchives(reportsDir) {
  if (!existsSync(reportsDir)) {
    return { available: false, reason: `Reports directory not found: ${reportsDir}`, snapshots: [], properties: {} };
  }

  const dirs = readdirSync(reportsDir)
    .filter((name) => /^gsc-\d{4}-\d{2}-\d{2}$/.test(name))
    .filter((name) => {
      try {
        return statSync(resolve(reportsDir, name)).isDirectory();
      } catch {
        return false;
      }
    })
    .sort();

  if (dirs.length === 0) {
    return { available: false, reason: 'No gsc-YYYY-MM-DD archive directories found', snapshots: [], properties: {} };
  }

  const latestTwo = dirs.slice(-2);
  const prevDirName = latestTwo.length === 2 ? latestTwo[0] : null;
  const currDirName = latestTwo[latestTwo.length - 1];

  const propertySpecs = [
    { id: 'nologinTools', label: 'nologin.tools', zipName: 'nologin-tools-performance.zip' },
    { id: 'nologintoolsOrg', label: 'nologintools.org', zipName: 'nologintools-org-performance.zip' },
  ];

  /** @type {Record<string, any>} */
  const properties = {};

  for (const spec of propertySpecs) {
    const currZipPath = resolve(reportsDir, currDirName, spec.zipName);
    const prevZipPath = prevDirName ? resolve(reportsDir, prevDirName, spec.zipName) : null;

    if (!existsSync(currZipPath)) {
      properties[spec.id] = {
        label: spec.label,
        available: false,
        reason: `Missing ${spec.zipName} in ${currDirName}`,
      };
      continue;
    }

    const currParsed = parseGscPerformanceZip(readFileSync(currZipPath));
    const prevParsed =
      prevZipPath && existsSync(prevZipPath) ? parseGscPerformanceZip(readFileSync(prevZipPath)) : null;

    properties[spec.id] = {
      label: spec.label,
      available: true,
      currentSnapshot: currDirName,
      previousSnapshot: prevParsed ? prevDirName : null,
      current: {
        dateRange: currParsed.dateRange,
        clicks: currParsed.clicks,
        impressions: currParsed.impressions,
        ctrPct: currParsed.ctrPct,
        avgPosition: currParsed.avgPosition,
        queryCount: currParsed.queryCount,
        pageCount: currParsed.pageCount,
      },
      previous: prevParsed
        ? {
            dateRange: prevParsed.dateRange,
            clicks: prevParsed.clicks,
            impressions: prevParsed.impressions,
            ctrPct: prevParsed.ctrPct,
            avgPosition: prevParsed.avgPosition,
            queryCount: prevParsed.queryCount,
            pageCount: prevParsed.pageCount,
          }
        : null,
      delta: prevParsed
        ? {
            clicks: currParsed.clicks - prevParsed.clicks,
            impressions: currParsed.impressions - prevParsed.impressions,
            ctrPct: Number((currParsed.ctrPct - prevParsed.ctrPct).toFixed(2)),
            avgPosition: Number((currParsed.avgPosition - prevParsed.avgPosition).toFixed(2)),
            queryCount: currParsed.queryCount - prevParsed.queryCount,
            pageCount: currParsed.pageCount - prevParsed.pageCount,
          }
        : null,
      topPagesDelta: computeRankedDelta(prevParsed?.topPages ?? [], currParsed.topPages, 5),
      topQueriesDelta: computeRankedDelta(prevParsed?.topQueries ?? [], currParsed.topQueries, 5),
    };
  }

  return {
    available: true,
    snapshots: latestTwo,
    previousSnapshot: prevDirName,
    currentSnapshot: currDirName,
    properties,
  };
}

// ---------------------------------------------------------------------------
// 3. Live Sitemap, HTML Budget, Edge Cache & Redirect Probes
// ---------------------------------------------------------------------------

/**
 * Extract `<loc>` URLs inside `<sitemap>` blocks from a `<sitemapindex>`.
 * @param {string} xml
 * @returns {string[]}
 */
export function extractSitemapIndexLocs(xml) {
  /** @type {string[]} */
  const locs = [];
  const regex = /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    const loc = match[1].match(/<loc>\s*(https?:\/\/[^<\s]+)\s*<\/loc>/i);
    if (loc) locs.push(loc[1]);
  }
  return locs;
}

/**
 * Count `<url><loc>` entries in a `<urlset>` XML document.
 * @param {string} xml
 * @returns {number}
 */
export function countUrlsetLocs(xml) {
  let count = 0;
  const regex = /<url\b[^>]*>[\s\S]*?<loc>\s*https?:\/\/[^<\s]+\s*<\/loc>[\s\S]*?<\/url>/gi;
  while (regex.exec(xml) !== null) count++;
  return count;
}

/**
 * Probe live endpoints unless `--offline` is passed.
 * @param {{
 *   siteUrl?: string,
 *   wwwOrgUrl?: string,
 *   expectedOrgRedirect?: string,
 *   fetchImpl?: typeof fetch,
 *   cacheWarmDelayMs?: number,
 * }} [options]
 */
export async function probeLiveEndpoints(options = {}) {
  const siteUrl = (options.siteUrl || 'https://nologin.tools').replace(/\/+$/, '');
  const wwwOrgUrl = options.wwwOrgUrl || 'https://www.nologintools.org/';
  const expectedOrgRedirect = options.expectedOrgRedirect || 'https://nologintools.org/';
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const cacheWarmDelayMs = options.cacheWarmDelayMs ?? 150;

  const requestHeaders = {
    'User-Agent': 'NoLoginTools-WeeklySEOStatus/1.0',
    'Accept-Language': 'en-US,en;q=0.9',
  };

  // a) Sitemap index + 4 child sitemaps
  const sitemapIndexUrl = `${siteUrl}/sitemap.xml`;
  const indexRes = await fetchImpl(sitemapIndexUrl, { headers: requestHeaders });
  const indexXml = indexRes.ok ? await indexRes.text() : '';
  const childLocs = indexRes.ok ? extractSitemapIndexLocs(indexXml) : [];

  /** @type {Record<string, { status: number, urlCount: number }>} */
  const childSitemaps = {};
  let totalSitemapUrls = 0;

  for (const childLoc of childLocs) {
    const childName = new URL(childLoc).pathname.replace(/^\/+/, '');
    const childRes = await fetchImpl(childLoc, { headers: requestHeaders });
    const childXml = childRes.ok ? await childRes.text() : '';
    const urlCount = childRes.ok ? countUrlsetLocs(childXml) : 0;
    childSitemaps[childName] = { status: childRes.status, urlCount };
    totalSitemapUrls += urlCount;
  }

  const allExpectedChildrenPresent = EXPECTED_CHILD_SITEMAPS.every(
    (name) => childSitemaps[name] && childSitemaps[name].status === 200 && childSitemaps[name].urlCount > 0
  );

  // b) Homepage HTML byte budget (<350KB) & X-Edge-Cache MISS -> HIT probe
  const homeUrl = `${siteUrl}/`;
  const homeRes1 = await fetchImpl(homeUrl, { headers: requestHeaders, redirect: 'manual' });
  const homeHtml = await homeRes1.text();
  const homeBytes = Buffer.byteLength(homeHtml, 'utf-8');
  const firstEdgeCache = homeRes1.headers.get('x-edge-cache') || null;

  if (firstEdgeCache === 'MISS' && cacheWarmDelayMs > 0) {
    await new Promise((r) => setTimeout(r, cacheWarmDelayMs));
  }

  const homeRes2 = await fetchImpl(homeUrl, { headers: requestHeaders, redirect: 'manual' });
  await homeRes2.text();
  const secondEdgeCache = homeRes2.headers.get('x-edge-cache') || null;

  const byteBudgetOk = homeRes1.status === 200 && homeBytes > 0 && homeBytes < HTML_BYTE_BUDGET;
  const edgeCacheTransition = `${firstEdgeCache || 'NONE'} -> ${secondEdgeCache || 'NONE'}`;
  const edgeCacheOk = secondEdgeCache === 'HIT';

  // c) https://www.nologintools.org/ 301 -> https://nologintools.org/
  const orgRes = await fetchImpl(wwwOrgUrl, { headers: requestHeaders, redirect: 'manual' });
  const orgLocation = orgRes.headers.get('location') || null;
  const orgRedirectOk = orgRes.status === 301 && orgLocation === expectedOrgRedirect;

  return {
    sitemaps: {
      indexUrl: sitemapIndexUrl,
      indexStatus: indexRes.status,
      childCount: childLocs.length,
      allExpectedChildrenPresent,
      children: childSitemaps,
      totalUrls: totalSitemapUrls,
    },
    homepage: {
      url: homeUrl,
      status: homeRes1.status,
      htmlBytes: homeBytes,
      htmlKb: Number((homeBytes / 1024).toFixed(1)),
      budgetBytes: HTML_BYTE_BUDGET,
      byteBudgetOk,
      firstEdgeCache,
      secondEdgeCache,
      edgeCacheTransition,
      edgeCacheOk,
    },
    orgCanonicalRedirect: {
      sourceUrl: wwwOrgUrl,
      status: orgRes.status,
      location: orgLocation,
      expectedLocation: expectedOrgRedirect,
      ok: orgRedirectOk,
    },
  };
}

// ---------------------------------------------------------------------------
// Orchestrator & Report Formatter
// ---------------------------------------------------------------------------

/**
 * Format signed delta number for human output (`+48`, `-2`, `0`).
 * @param {number} n
 */
function fmtSigned(n) {
  return n > 0 ? `+${n}` : `${n}`;
}

/**
 * Render a human-readable checkpoint dashboard string.
 * @param {Record<string, any>} report
 */
export function formatWeeklyStatusReport(report) {
  const lines = [];
  lines.push(`# Weekly SEO & GSC Checkpoint Status (${report.generatedAt})`);
  lines.push('');

  // Section 1: Catalog & Sitemap Tiered-Gate Readiness
  lines.push('## 1. Catalog & Sitemap Tiered-Gate Readiness');
  const cat = report.catalog;
  if (!cat.available) {
    lines.push('- Status: build-data.json not found locally (run `node scripts/fetch-build-data.mjs` first).');
  } else {
    lines.push(
      `- Approved Tools: **${cat.totalApproved}** (EN: ${cat.enCount}, ZH: ${cat.zhCount}, EN/ZH Parity: **${cat.enZhParityPct}%**, Editorial EN/ZH: ${cat.editorialEnCount}/${cat.editorialZhCount})`
    );
    lines.push(
      `- **Tier-1 Priority Tools** (CADES >= 80 OR Featured OR Badge): **${cat.tier1.total}** tools -> **${cat.tier1.totalToolSitemapUrls}** sitemap URLs (${cat.tier1.enSitemapUrls} EN + ${cat.tier1.zhSitemapUrls} ZH)`
    );
    lines.push(
      `  - Breakdown: Editor's Choice (>=90) = ${cat.tier1.scoreGe90}, Highly Recommended (80–89) = ${cat.tier1.score80To89}, Promoted (<80 via Featured/Badge) = ${cat.tier1.promotedViaFeaturedOrBadge} (Catalog Featured: ${cat.tier1.featuredTotal}, Verified Badge: ${cat.tier1.badgeVerifiedTotal})`
    );
    lines.push(
      `- **Tier-2 Tools** (CADES 70–79, non-promoted): **${cat.tier2.total}** tools -> **${cat.tier2.totalToolSitemapUrls}** sitemap URLs (${cat.tier2.enSitemapUrls} EN + ${cat.tier2.zhSitemapUrls} ZH)`
    );
    lines.push(
      `- **Tier-3 / Emergency** (<70 or unscored, non-promoted): **${cat.tier3.total}** tools (<70: ${cat.tier3.scoreLt70}, unscored: ${cat.tier3.unscored}) -> **${cat.tier3.totalToolSitemapUrls}** sitemap URLs`
    );
    lines.push(
      `- **T+7d Tiered-Gate Readiness**: Full tool sitemaps = **${cat.sitemapComparison.currentToolSitemapUrls}** URLs vs Tier-1-only = **${cat.sitemapComparison.tier1OnlyToolSitemapUrls}** URLs (holds back ${cat.sitemapComparison.heldBackUrlsIfTieredGateEnabled} URLs / -${cat.sitemapComparison.reductionPct}%)`
    );
  }
  lines.push('');

  // Section 2: GSC Archive Comparison
  lines.push('## 2. GSC Longitudinal Performance Delta');
  const gsc = report.gsc;
  if (!gsc.available) {
    lines.push(`- No local GSC archives compared (${gsc.reason}).`);
  } else {
    lines.push(
      `- Compared Snapshots: **${gsc.previousSnapshot || 'N/A (single snapshot)'}** -> **${gsc.currentSnapshot}**`
    );
    for (const prop of Object.values(gsc.properties)) {
      if (!prop.available) {
        lines.push(`- **${prop.label}**: unavailable (${prop.reason})`);
        continue;
      }
      const c = prop.current;
      const d = prop.delta;
      if (d) {
        lines.push(
          `- **${prop.label}**: Clicks **${c.clicks}** (${fmtSigned(d.clicks)}) · Impressions **${c.impressions}** (${fmtSigned(d.impressions)}) · CTR **${c.ctrPct}%** (${fmtSigned(d.ctrPct)}pp) · Avg Pos **${c.avgPosition}** (${fmtSigned(d.avgPosition)})`
        );
      } else {
        lines.push(
          `- **${prop.label}**: Clicks **${c.clicks}** · Impressions **${c.impressions}** · CTR **${c.ctrPct}%** · Avg Pos **${c.avgPosition}**`
        );
      }
      if (prop.topPagesDelta.length > 0) {
        const topPageSummary = prop.topPagesDelta
          .slice(0, 3)
          .map((p) => `${p.key} (${p.clicks}c/${p.impressions}i [${fmtSigned(p.impressionsDelta)}i], pos ${p.position})`)
          .join('; ');
        lines.push(`  - Top Pages: ${topPageSummary}`);
      }
      if (prop.topQueriesDelta.length > 0) {
        const topQuerySummary = prop.topQueriesDelta
          .slice(0, 3)
          .map((q) => `"${q.key}" (${q.clicks}c/${q.impressions}i [${fmtSigned(q.impressionsDelta)}i], pos ${q.position})`)
          .join('; ');
        lines.push(`  - Top Queries: ${topQuerySummary}`);
      }
    }
  }
  lines.push('');

  // Section 3: Live Probe
  lines.push('## 3. Live Edge, Sitemap & Canonical Redirect Probe');
  if (report.offline) {
    lines.push('- Skipped (`--offline` mode).');
  } else if (report.liveError) {
    lines.push(`- Probe Error: ${report.liveError}`);
  } else if (report.live) {
    const { sitemaps, homepage, orgCanonicalRedirect } = report.live;
    const childBreakdown = Object.entries(sitemaps.children)
      .map(([name, info]) => `${name}=${info.urlCount}`)
      .join(', ');
    lines.push(
      `- Sitemaps (${sitemaps.indexStatus}, ${sitemaps.allExpectedChildrenPresent ? 'PASS' : 'WARN'}): **${sitemaps.totalUrls}** total URLs across ${sitemaps.childCount} child sitemaps (${childBreakdown})`
    );
    lines.push(
      `- Homepage HTML Budget (${homepage.byteBudgetOk ? 'PASS' : 'FAIL'}): **${homepage.htmlKb} KB** (${homepage.htmlBytes} B < ${homepage.budgetBytes} B / 350 KB)`
    );
    lines.push(
      `- Edge HTML Cache (${homepage.edgeCacheOk ? 'PASS' : 'WARN'}): \`X-Edge-Cache: ${homepage.edgeCacheTransition}\``
    );
    lines.push(
      `- Org Canonical Redirect (${orgCanonicalRedirect.ok ? 'PASS' : 'FAIL'}): \`${orgCanonicalRedirect.sourceUrl}\` -> HTTP ${orgCanonicalRedirect.status} \`${orgCanonicalRedirect.location}\``
    );
  }

  return lines.join('\n');
}

/**
 * Run the full weekly SEO status check (pure read-only).
 * @param {{
 *   rootDir?: string,
 *   reportsDir?: string,
 *   offline?: boolean,
 *   fetchImpl?: typeof fetch,
 *   cacheWarmDelayMs?: number,
 * }} [options]
 */
export async function runWeeklySeoStatus(options = {}) {
  const rootDir = options.rootDir || ROOT;
  const offline = Boolean(options.offline);

  // Resolve reportsDir: prefer explicit reportsDir/SEO_REPORTS_DIR, else rootDir/reports,
  // else main git worktree reports/ when running inside an isolated git worktree.
  let reportsDir = options.reportsDir || process.env.SEO_REPORTS_DIR || resolve(rootDir, 'reports');
  if (!options.reportsDir && !existsSync(reportsDir)) {
    const dotGitPath = resolve(rootDir, '.git');
    try {
      if (existsSync(dotGitPath) && statSync(dotGitPath).isFile()) {
        const gitPtr = readFileSync(dotGitPath, 'utf-8').trim();
        const match = gitPtr.match(/^gitdir:\s*(.+)$/i);
        if (match) {
          const gitDir = resolve(rootDir, match[1].trim());
          const mainWorktreeRoot = resolve(gitDir, '../../..');
          const mainReports = resolve(mainWorktreeRoot, 'reports');
          if (existsSync(mainReports)) {
            reportsDir = mainReports;
          }
        }
      }
    } catch {
      // Non-blocking fallback
    }
  }

  const buildDataPath = resolve(rootDir, 'src/data/build-data.json');
  const editorialPath = resolve(rootDir, 'src/data/tool-editorial.json');
  const zhPath = resolve(rootDir, 'src/data/translations/zh.json');

  const buildData = existsSync(buildDataPath)
    ? JSON.parse(readFileSync(buildDataPath, 'utf-8'))
    : null;
  const editorialData = existsSync(editorialPath)
    ? JSON.parse(readFileSync(editorialPath, 'utf-8'))
    : {};
  const zhTranslations = existsSync(zhPath)
    ? JSON.parse(readFileSync(zhPath, 'utf-8'))
    : {};

  const catalog = computeCatalogReadiness({ buildData, editorialData, zhTranslations });
  const gsc = compareGscArchives(reportsDir);

  let live = null;
  let liveError = null;
  if (!offline) {
    try {
      live = await probeLiveEndpoints({
        fetchImpl: options.fetchImpl,
        cacheWarmDelayMs: options.cacheWarmDelayMs,
      });
    } catch (/** @type {any} */ err) {
      liveError = err?.message || String(err);
    }
  }

  return {
    generatedAt: new Date().toISOString(),
    offline,
    catalog,
    gsc,
    live,
    liveError,
  };
}

async function main() {
  const { offline, json, reportsDir } = parseCliArgs(process.argv);
  const explicitReportsFlag = process.argv.includes('--reports-dir');
  const report = await runWeeklySeoStatus({
    offline,
    reportsDir: explicitReportsFlag ? reportsDir : undefined,
  });

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatWeeklyStatusReport(report));
  }
}

const isMain =
  process.argv[1] &&
  (fileURLToPath(import.meta.url) === process.argv[1] ||
    process.argv[1].endsWith('/seo-weekly-status.mjs'));

if (isMain) {
  main().catch((err) => {
    console.error(`[seo-weekly-status] Error: ${err.message}`);
    process.exit(1);
  });
}
