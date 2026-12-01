#!/usr/bin/env node
// @ts-check
/**
 * Push indexable URLs to the IndexNow protocol (Bing, Yandex, Seznam, Naver).
 *
 * Usage:
 *   node scripts/push-indexnow.mjs [--dry-run] [--local] [--remote] [--key <key>] [--limit <n>]
 */

import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');

export const DEFAULT_INDEXNOW_KEY = 'c8d3e2b14f6a7905182746359012abcd';
export const HOST = 'nologin.tools';

/**
 * Checks whether an XML string is a <sitemapindex> document.
 * @param {string} xml
 * @returns {boolean}
 */
export function isSitemapIndex(xml) {
  return /<sitemapindex\b/i.test(xml);
}

/**
 * Extracts child sitemap <loc> URLs from a <sitemapindex> XML string.
 * @param {string} xml
 * @returns {string[]}
 */
export function parseSitemapIndexUrls(xml) {
  const urls = [];
  const blockRegex = /<sitemap\b[^>]*>([\s\S]*?)<\/sitemap>/gi;
  let blockMatch;
  while ((blockMatch = blockRegex.exec(xml)) !== null) {
    const locMatch = blockMatch[1].match(/<loc>(https?:\/\/[^<]+)<\/loc>/i);
    if (locMatch) {
      urls.push(locMatch[1].trim());
    }
  }
  return urls;
}

/**
 * Extracts all <loc> URLs from a sitemap <urlset> XML string.
 * @param {string} xml
 * @returns {string[]}
 */
export function extractUrlsFromSitemap(xml) {
  const urls = [];
  const regex = /<loc>(https?:\/\/[^<]+)<\/loc>/g;
  let match;
  while ((match = regex.exec(xml)) !== null) {
    urls.push(match[1].trim());
  }
  return urls;
}

/**
 * Expands a local sitemap XML string (either <urlset> or <sitemapindex>) using files in baseDir.
 * @param {string} xml
 * @param {string} baseDir
 * @returns {string[]}
 */
export function expandLocalSitemapXml(xml, baseDir = resolve(ROOT, 'dist')) {
  if (!isSitemapIndex(xml)) {
    return Array.from(new Set(extractUrlsFromSitemap(xml)));
  }

  const seen = new Set();
  for (const childUrl of parseSitemapIndexUrls(xml)) {
    const childRel = new URL(childUrl).pathname.replace(/^\/+/, '');
    const childPath = resolve(baseDir, childRel);
    if (!existsSync(childPath)) {
      throw new Error(`Missing local child sitemap file: ${childPath}`);
    }
    const childXml = readFileSync(childPath, 'utf-8');
    for (const u of extractUrlsFromSitemap(childXml)) {
      seen.add(u);
    }
  }
  return Array.from(seen);
}

/**
 * Expands a remote sitemap XML string (either <urlset> or <sitemapindex>) via fetchImpl.
 * @param {string} xml
 * @param {typeof fetch} fetchImpl
 * @returns {Promise<string[]>}
 */
export async function expandRemoteSitemapXml(xml, fetchImpl = fetch) {
  if (!isSitemapIndex(xml)) {
    return Array.from(new Set(extractUrlsFromSitemap(xml)));
  }

  const seen = new Set();
  for (const childUrl of parseSitemapIndexUrls(xml)) {
    const childRes = await fetchImpl(childUrl);
    if (!childRes.ok) {
      throw new Error(`Failed to fetch child sitemap ${childUrl}: HTTP ${childRes.status}`);
    }
    const childXml = await childRes.text();
    for (const u of extractUrlsFromSitemap(childXml)) {
      seen.add(u);
    }
  }
  return Array.from(seen);
}

/**
 * Prepares IndexNow payload.
 * @param {string[]} urls
 * @param {string} key
 * @returns {object}
 */
export function buildIndexNowPayload(urls, key = DEFAULT_INDEXNOW_KEY) {
  return {
    host: HOST,
    key,
    keyLocation: `https://${HOST}/${key}.txt`,
    urlList: urls,
  };
}

/**
 * Main execution function
 * @param {{
 *   dryRun?: boolean,
 *   local?: boolean,
 *   localDir?: string,
 *   key?: string,
 *   limit?: number,
 *   sitemapXml?: string,
 *   fetchImpl?: typeof fetch
 * }} [options]
 */
export async function pushIndexNow(options = {}) {
  const isDryRun = options.dryRun ?? process.argv.includes('--dry-run');
  const preferLocal = options.local ?? (process.argv.includes('--local') && !process.argv.includes('--remote'));
  const key = options.key || DEFAULT_INDEXNOW_KEY;
  const fetchImpl = options.fetchImpl || fetch;
  const distDir = options.localDir || resolve(ROOT, 'dist');
  const distSitemap = resolve(distDir, 'sitemap.xml');
  const publicSitemap = resolve(ROOT, 'public/sitemap.xml');

  /** @type {string[]} */
  let urls = [];

  if (options.sitemapXml) {
    if (isSitemapIndex(options.sitemapXml)) {
      if (preferLocal && existsSync(distDir)) {
        urls = expandLocalSitemapXml(options.sitemapXml, distDir);
      } else {
        try {
          urls = await expandRemoteSitemapXml(options.sitemapXml, fetchImpl);
        } catch (err) {
          if (existsSync(distDir)) {
            urls = expandLocalSitemapXml(options.sitemapXml, distDir);
          } else {
            console.warn('[indexnow] Failed to expand sitemapindex:', err.message);
          }
        }
      }
    } else {
      urls = Array.from(new Set(extractUrlsFromSitemap(options.sitemapXml)));
    }
  } else {
    if (!preferLocal) {
      try {
        console.log(`[indexnow] Fetching live sitemap from https://${HOST}/sitemap.xml...`);
        const res = await fetchImpl(`https://${HOST}/sitemap.xml`);
        if (res.ok) {
          const remoteXml = await res.text();
          urls = await expandRemoteSitemapXml(remoteXml, fetchImpl);
        }
      } catch (err) {
        console.warn('[indexnow] Failed to fetch remote sitemap:', err.message);
      }
    }

    if (urls.length === 0 && existsSync(distSitemap)) {
      if (!preferLocal) {
        console.warn('[indexnow] Falling back to dist/sitemap.xml because the live sitemap was unavailable.');
      }
      const localXml = readFileSync(distSitemap, 'utf-8');
      urls = expandLocalSitemapXml(localXml, dirname(distSitemap));
    } else if (urls.length === 0 && existsSync(publicSitemap)) {
      console.warn('[indexnow] Falling back to public/sitemap.xml because the live sitemap was unavailable.');
      const publicXml = readFileSync(publicSitemap, 'utf-8');
      urls = expandLocalSitemapXml(publicXml, dirname(publicSitemap));
    }
  }

  if (urls.length === 0) {
    console.error('[indexnow] Error: No URLs extracted from sitemap. Run `pnpm build` first or ensure site is accessible.');
    return { success: false, count: 0 };
  }

  const limitIndex = process.argv.indexOf('--limit');
  const limit = options.limit ?? (limitIndex !== -1 ? parseInt(process.argv[limitIndex + 1], 10) : undefined);
  const targetUrls = limit ? urls.slice(0, limit) : urls;

  const payload = buildIndexNowPayload(targetUrls, key);

  console.log(`[indexnow] Prepared ${targetUrls.length} URLs for submission to IndexNow.`);
  console.log(`[indexnow] Key: ${payload.key}`);
  console.log(`[indexnow] Key Location: ${payload.keyLocation}`);

  if (isDryRun) {
    console.log('[indexnow] DRY RUN MODE: submission skipped.');
    console.log('[indexnow] Sample URLs:', targetUrls.slice(0, 5));
    return { success: true, count: targetUrls.length, dryRun: true, urls: targetUrls };
  }

  const endpoints = [
    'https://api.indexnow.org/indexnow',
    'https://www.bing.com/indexnow',
  ];
  const endpointResults = [];

  for (const endpoint of endpoints) {
    try {
      console.log(`[indexnow] Submitting to ${endpoint}...`);
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
        },
        body: JSON.stringify(payload),
      });

      if (res.ok || res.status === 202) {
        console.log(`[indexnow] Success (${res.status}) from ${endpoint}`);
        endpointResults.push({ endpoint, ok: true, status: res.status });
      } else {
        const text = await res.text().catch(() => '');
        console.warn(`[indexnow] Warning: Response ${res.status} from ${endpoint}: ${text}`);
        endpointResults.push({ endpoint, ok: false, status: res.status, error: text });
      }
    } catch (err) {
      console.error(`[indexnow] Submission error from ${endpoint}:`, err);
      endpointResults.push({ endpoint, ok: false, status: null, error: err.message });
    }
  }

  const successCount = endpointResults.filter((result) => result.ok).length;
  return {
    success: successCount === endpoints.length,
    partial: successCount > 0 && successCount < endpoints.length,
    successCount,
    endpointResults,
    count: targetUrls.length,
    dryRun: false,
  };
}

// Run directly if invoked as main script
const isMain = process.argv[1] && process.argv[1].endsWith('push-indexnow.mjs');
if (isMain) {
  pushIndexNow().then((res) => {
    if (!res.success) {
      process.exit(1);
    }
  });
}
