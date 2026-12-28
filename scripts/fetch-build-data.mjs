// @ts-check
/**
 * Fetch build data from Cloudflare D1 REST API for static site generation.
 *
 * Usage:
 *   node scripts/fetch-build-data.mjs          # fetch from remote D1
 *   node scripts/fetch-build-data.mjs --mock   # generate empty data (for PR build checks)
 *
 * Required env vars (non-mock):
 *   CLOUDFLARE_API_TOKEN
 *   CLOUDFLARE_ACCOUNT_ID
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT_PATH = resolve(__dirname, '../src/data/build-data.json');
const APPROVED_SLUGS_PATH = resolve(__dirname, '../src/data/approved-slugs.json');

const isMock = process.argv.includes('--mock');
const includePending = process.argv.includes('--include-pending');

if (isMock) {
  console.log('[build-data] Generating mock data...');
  const mockData = {
    generatedAt: new Date().toISOString(),
    tools: [],
  };
  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
  writeFileSync(OUTPUT_PATH, JSON.stringify(mockData, null, 2));
  writeFileSync(APPROVED_SLUGS_PATH, '[]\n');
  console.log(`[build-data] Mock data written to ${OUTPUT_PATH}`);
  process.exit(0);
}

// Read database_id from wrangler.jsonc
const wranglerPath = resolve(__dirname, '../wrangler.jsonc');
const wranglerContent = readFileSync(wranglerPath, 'utf-8');
// Strip JSONC comments (// and /* */) while preserving strings like URLs
function stripJsonComments(str) {
  let result = '';
  let inString = false;
  for (let i = 0; i < str.length; i++) {
    if (inString) {
      if (str[i] === '\\') { result += str[i] + (str[i + 1] || ''); i++; continue; }
      if (str[i] === '"') inString = false;
      result += str[i];
    } else if (str[i] === '"') {
      inString = true;
      result += str[i];
    } else if (str[i] === '/' && str[i + 1] === '/') {
      while (i < str.length && str[i] !== '\n') i++;
      i--; // let loop increment handle newline
    } else if (str[i] === '/' && str[i + 1] === '*') {
      i += 2;
      while (i < str.length && !(str[i] === '*' && str[i + 1] === '/')) i++;
      i++; // skip closing /
    } else {
      result += str[i];
    }
  }
  return result;
}
const wranglerJson = JSON.parse(
  stripJsonComments(wranglerContent).replace(/,(\s*[}\]])/g, '$1')
);
const databaseId = wranglerJson.d1_databases?.[0]?.database_id;
if (!databaseId) {
  console.error('[build-data] Could not find database_id in wrangler.jsonc');
  process.exit(1);
}

import { execSync } from 'node:child_process';

const apiToken = process.env.CLOUDFLARE_API_TOKEN;
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
const useWranglerCli = !apiToken || !accountId;

if (useWranglerCli) {
  console.log('[build-data] CLOUDFLARE_API_TOKEN not set; falling back to wrangler CLI (remote D1)...');
}

const D1_API = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;

/**
 * Execute a SQL query against D1 (REST API or wrangler CLI).
 * @param {string} sql
 * @param {any[]} [params]
 * @returns {Promise<any[]>}
 */
async function queryD1(sql, params = []) {
  if (!useWranglerCli) {
    const body = { sql, params };
    const res = await fetch(D1_API, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const text = await res.text();
      throw new Error(`D1 API error (${res.status}): ${text}`);
    }

    const json = await res.json();
    if (!json.success) {
      throw new Error(`D1 query failed: ${JSON.stringify(json.errors)}`);
    }

    return json.result?.[0]?.results ?? [];
  }

  // Fallback via wrangler CLI with retry
  let formattedSql = sql;
  for (const p of params) {
    const val = typeof p === 'string' ? `'${p.replace(/'/g, "''")}'` : p;
    formattedSql = formattedSql.replace('?', String(val));
  }
  const cleanSql = formattedSql.replace(/\n\s*/g, ' ').trim();
  
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const out = execSync(
        `npx wrangler d1 execute nologin-tools-db --remote --json --command "${cleanSql.replace(/"/g, '\\"')}"`,
        {
          cwd: resolve(__dirname, '..'),
          encoding: 'utf-8',
          maxBuffer: 20 * 1024 * 1024,
        }
      );
      const parsed = JSON.parse(out);
      return parsed[0]?.results ?? [];
    } catch (err) {
      if (attempt === 3) throw err;
      console.log(`[build-data] Query attempt ${attempt} failed, retrying in 2s...`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}


const statusClause = includePending ? `status != 'rejected'` : `status = 'approved'`;
const joinedStatusClause = includePending ? `tools.status != 'rejected'` : `tools.status = 'approved'`;

console.log(`[build-data] Fetching data from D1 (${includePending ? 'approved + pending' : 'approved only'})...`);

// Query 1: Approved tools only by default (keeps build-data.json small, avoids PII, cuts D1 reads ~85%)
const toolRows = await queryD1(`
  SELECT id, slug, name, url, description, core_task, seo_title, seo_description,
         seo_focus_keyword, seo_intent, seo_task_phrase, status,
         submitted_at, approved_at, content_updated_at, rejection_reason,
         archive_url, is_featured, featured_at,
         twitter_url, github_url, discord_url, repo_url,
         github_stars, github_forks, github_license, github_language,
         github_updated_at, github_fetched_at
  FROM tools
  WHERE ${statusClause}
  ORDER BY id
`);

console.log(`[build-data] Fetched ${toolRows.length} tools`);

// Filter out tools with invalid or excessively long slugs (e.g. spam/malformed submissions)
// Linux file system limit is 255 bytes (NAME_MAX), and legitimate slugs are under 80 chars.
const validSlugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const validTools = toolRows.filter((t) => {
  if (!t.slug || typeof t.slug !== 'string') {
    console.warn(`[build-data] Skipping tool ID ${t.id}: missing slug`);
    return false;
  }
  // Normalize legacy slugs ending in -index-html
  if (t.slug.endsWith('-index-html')) {
    t.slug = t.slug.replace(/-index-html$/, '');
  }
  if (t.slug.length > 100 || t.slug.length < 2) {
    console.warn(`[build-data] Skipping tool ID ${t.id} (${t.name}): invalid slug length (${t.slug.length} chars)`);
    return false;
  }
  if (!validSlugPattern.test(t.slug)) {
    console.warn(`[build-data] Skipping tool ID ${t.id} (${t.name}): invalid slug format (${t.slug})`);
    return false;
  }
  return true;
});
console.log(`[build-data] Kept ${validTools.length} valid tools after slug validation`);

// Query 2: All tags for selected tools
const tagRows = await queryD1(`
  SELECT t.tool_id, t.tag_key, t.tag_value
  FROM tags t
  INNER JOIN tools ON tools.id = t.tool_id
  WHERE ${joinedStatusClause}
`);

console.log(`[build-data] Fetched ${tagRows.length} tags`);

// Query 3: Health checks — last 5 per tool + 14-day history for timeline
// Uses idx_health_checks_checked_at (migration 0009) to avoid full-table scans.
const fourteenDaysAgoSec = Math.floor((Date.now() - 14 * 86400000) / 1000);
const healthRows = await queryD1(`
  SELECT hc.tool_id, hc.is_online, hc.checked_at, hc.http_status, hc.response_time_ms
  FROM health_checks hc
  INNER JOIN tools ON tools.id = hc.tool_id
  WHERE ${joinedStatusClause}
    AND hc.checked_at > ?
  ORDER BY hc.checked_at DESC
`, [fourteenDaysAgoSec]);

console.log(`[build-data] Fetched ${healthRows.length} health checks`);

// Query 4: Badge displays
const badgeRows = await queryD1(`
  SELECT bd.tool_id, bd.display_type
  FROM badge_displays bd
  INNER JOIN tools ON tools.id = bd.tool_id
  WHERE ${joinedStatusClause}
`);

console.log(`[build-data] Fetched ${badgeRows.length} badge displays`);

// Build lookup maps
const tagMap = new Map();
for (const row of tagRows) {
  const id = row.tool_id;
  if (!tagMap.has(id)) tagMap.set(id, []);
  tagMap.get(id).push({ tagKey: row.tag_key, tagValue: row.tag_value });
}

const badgeMap = new Map();
for (const row of badgeRows) {
  badgeMap.set(row.tool_id, row.display_type);
}

// Group health checks per tool: recent 5 + 14-day history
const healthPerTool = new Map();
for (const row of healthRows) {
  const id = row.tool_id;
  if (!healthPerTool.has(id)) healthPerTool.set(id, []);
  healthPerTool.get(id).push(row);
}

/**
 * Convert D1 timestamp (string, Unix seconds, or Unix ms) to ISO string.
 * @param {number|string|null} ts
 * @returns {string|null}
 */
function toISO(ts) {
  if (ts == null) return null;
  if (typeof ts === 'string') {
    const parsed = new Date(ts);
    if (!isNaN(parsed.getTime())) return parsed.toISOString();
    const num = Number(ts);
    if (!isNaN(num)) {
      return (num > 1e11 ? new Date(num) : new Date(num * 1000)).toISOString();
    }
    return null;
  }
  if (typeof ts === 'number') {
    if (isNaN(ts)) return null;
    return (ts > 1e11 ? new Date(ts) : new Date(ts * 1000)).toISOString();
  }
  return null;
}

// Assemble output
const tools = validTools.map((t) => {
  const id = t.id;
  const allChecks = healthPerTool.get(id) || [];

  // Recent 5 for effective status computation
  const healthChecks = allChecks.slice(0, 5).map((c) => ({
    isOnline: c.is_online === 1,
    checkedAt: toISO(c.checked_at),
    httpStatus: c.http_status,
    responseTimeMs: c.response_time_ms,
  }));

  // Full 14-day history for timeline
  const healthHistory = allChecks.map((c) => ({
    isOnline: c.is_online === 1,
    checkedAt: toISO(c.checked_at),
  }));

  return {
    id,
    slug: t.slug,
    name: t.name,
    url: t.url,
    description: t.description,
    coreTask: t.core_task,
    seoTitle: t.seo_title || null,
    seoDescription: t.seo_description || null,
    seoFocusKeyword: t.seo_focus_keyword || null,
    seoIntent: t.seo_intent || null,
    seoTaskPhrase: t.seo_task_phrase || null,
    status: t.status,
    submittedAt: toISO(t.submitted_at),
    approvedAt: toISO(t.approved_at),
    contentUpdatedAt: toISO(t.content_updated_at),
    rejectionReason: t.rejection_reason,
    submitterEmail: null,
    archiveUrl: t.archive_url,
    isFeatured: t.is_featured === 1,
    featuredAt: toISO(t.featured_at),
    twitterUrl: t.twitter_url || null,
    githubUrl: t.github_url || null,
    discordUrl: t.discord_url || null,
    repoUrl: t.repo_url || null,
    githubStars: t.github_stars ?? null,
    githubForks: t.github_forks ?? null,
    githubLicense: t.github_license || null,
    githubLanguage: t.github_language || null,
    githubUpdatedAt: toISO(t.github_updated_at),
    githubFetchedAt: toISO(t.github_fetched_at),
    tags: tagMap.get(id) || [],
    healthChecks,
    healthHistory,
    badgeDisplayType: badgeMap.get(id) || null,
  };
});

const buildData = {
  generatedAt: new Date().toISOString(),
  tools,
};

mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
writeFileSync(OUTPUT_PATH, JSON.stringify(buildData, null, 2));
const approvedSlugs = tools
  .filter((t) => t.status === 'approved')
  .map((t) => t.slug)
  .sort();
writeFileSync(APPROVED_SLUGS_PATH, JSON.stringify(approvedSlugs) + '\n');
console.log(`[build-data] Written ${tools.length} tools to ${OUTPUT_PATH} (${approvedSlugs.length} approved slugs -> ${APPROVED_SLUGS_PATH})`);
