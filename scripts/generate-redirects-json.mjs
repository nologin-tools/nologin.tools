#!/usr/bin/env node
// @ts-check
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const REDIRECTS_FILE = resolve(ROOT, 'public/_redirects');
const JSON_FILE = resolve(ROOT, 'src/data/redirects.json');

/**
 * Rejected / delisted tool slugs with external badge or GSC crawl footprints
 * that must always be preserved in src/data/redirects.json even if public/_redirects
 * is regenerated independently.
 * @type {Record<string, string>}
 */
export const EXTRA_TOOL_CATEGORY_REDIRECTS = {
  'cleanvideotext-com': 'media',
  'airapmaker-app': 'media',
  'cursiveaz-com': 'education',
  'sqtlow7jjmgjdgncr4fhmf7pki-srv-us-tools-order-csv-check': 'data',
  '7dstest-app': 'productivity',
  'gridforart-com': 'design',
  'getaskai-com': 'ai',
  '2n9ht-com-text-checker': 'writing',
  'fwd2-app': 'privacy',
  'extract-express': 'media',
  'kivtools-com': 'development',
  'printstencil-com-pumpkin-painting-stencils-name-stencil': 'design',
  'entityminder-smoke-web-app-em-lookup': 'productivity',
  'perplexity-ai': 'ai',
};

/**
 * Expand slug -> categorySlug into all 8 EN/ZH tool & badge canonical 301 mappings.
 * @param {Record<string, string>} map
 * @returns {Record<string, string>}
 */
export function buildToolCategoryRedirects(map) {
  /** @type {Record<string, string>} */
  const out = {};
  for (const [slug, categorySlug] of Object.entries(map)) {
    out[`/tool/${slug}`] = `/category/${categorySlug}`;
    out[`/tool/${slug}/`] = `/category/${categorySlug}`;
    out[`/badge/${slug}`] = `/category/${categorySlug}`;
    out[`/badge/${slug}/`] = `/category/${categorySlug}`;
    out[`/zh/tool/${slug}`] = `/zh/category/${categorySlug}`;
    out[`/zh/tool/${slug}/`] = `/zh/category/${categorySlug}`;
    out[`/zh/badge/${slug}`] = `/zh/category/${categorySlug}`;
    out[`/zh/badge/${slug}/`] = `/zh/category/${categorySlug}`;
  }
  return out;
}

export const EXTRA_REDIRECTS = buildToolCategoryRedirects(EXTRA_TOOL_CATEGORY_REDIRECTS);

export function generateRedirectsJson() {
  const content = readFileSync(REDIRECTS_FILE, 'utf-8');
  /** @type {Record<string, string>} */
  const redirects = {};

  // Preserve any existing exact-path entries in src/data/redirects.json so manual recovery rules are never lost
  if (existsSync(JSON_FILE)) {
    try {
      const existing = JSON.parse(readFileSync(JSON_FILE, 'utf-8'));
      for (const [from, to] of Object.entries(existing)) {
        if (typeof from === 'string' && typeof to === 'string' && !from.includes('*')) {
          redirects[from] = to;
        }
      }
    } catch {}
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const [from, to] = line.split(/\s+/);
    if (!from || !to || from.includes('*')) continue;

    redirects[from] = to;
    const cleanFrom = from === '/' ? '/' : from.replace(/\/+$/, '');
    redirects[cleanFrom] = to;
  }

  Object.assign(redirects, EXTRA_REDIRECTS);

  writeFileSync(JSON_FILE, JSON.stringify(redirects, null, 2) + '\n', 'utf-8');
  return Object.keys(redirects).length;
}

const isMain = process.argv[1] && process.argv[1].endsWith('generate-redirects-json.mjs');
if (isMain) {
  const count = generateRedirectsJson();
  console.log(`Generated src/data/redirects.json with ${count} static redirect rules.`);
}
