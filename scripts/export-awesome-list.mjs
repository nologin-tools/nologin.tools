// @ts-check
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, '..');
const BUILD_DATA_PATH = resolve(ROOT_DIR, 'src/data/build-data.json');
const TAG_DEFS_PATH = resolve(__dirname, 'tag-definitions.json');

const isDryRun = process.argv.includes('--dry-run');
const tagDefs = JSON.parse(readFileSync(TAG_DEFS_PATH, 'utf-8'));
const CATEGORY_ORDER = tagDefs.find((/** @type {{ key: string }} */ d) => d.key === 'category')?.values || [];

/**
 * Convert a category name into its URL slug.
 * @param {string} category
 * @returns {string}
 */
export function categoryToSlug(category) {
  return category.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Map raw approved build-data tools to the exported tools.json format.
 * @param {Array<Record<string, any>>} approvedTools
 */
export function buildExportToolsList(approvedTools) {
  return approvedTools.map((t) => {
    const categoryTag = (t.tags || []).find((/** @type {{ tagKey: string }} */ tag) => tag.tagKey === 'category')?.tagValue || null;
    return {
      slug: t.slug,
      name: t.name,
      url: t.url,
      reviewUrl: `https://nologin.tools/tool/${t.slug}`,
      description: t.description,
      coreTask: t.coreTask,
      category: categoryTag,
      featured: !!t.isFeatured,
      badge: t.badgeDisplayType || 'none',
      repoUrl: t.repoUrl || null,
      githubStars: t.githubStars ?? null,
    };
  });
}

export function generateAwesomeReadme(tools) {
  const toolCount = tools.length;
  const categoryLinks = CATEGORY_ORDER.map(
    (/** @type {string} */ cat) => `[${cat}](https://nologin.tools/category/${categoryToSlug(cat)})`
  ).join(' · ');

  let md = `# Awesome NoLogin Tools\n\n`;
  md += `[![Awesome](https://img.shields.io/badge/Awesome-fc60a8?logo=awesomelists&logoColor=white)](https://github.com/nologin-tools/awesome-nologin-tools)\n`;
  md += `[![Tools](https://img.shields.io/badge/Tools-${toolCount}-4c1)](https://nologin.tools)\n`;
  md += `[![License: CC0](https://img.shields.io/badge/License-CC0_1.0-lightgrey)](https://creativecommons.org/publicdomain/zero/1.0/)\n`;
  md += `[![Website](https://img.shields.io/badge/nologin.tools-Visit-blue)](https://nologin.tools)\n`;
  md += `[![Submit a Tool](https://img.shields.io/badge/Submit_a_Tool-orange)](https://nologin.tools/submit)\n\n`;
  md += `[![NoLogin Verified](https://nologin.tools/badges/flat.svg)](https://nologin.tools/badge)\n\n`;
  md += `> A curated list of privacy-friendly tools that work without requiring login or registration.\n`;
  md += `> Auto-generated from [nologin.tools](https://nologin.tools).\n\n`;
  md += `## Discover & Submit\n\n`;
  md += `Browse and search all tools at **[nologin.tools](https://nologin.tools)**.\n\n`;
  md += `Know a great tool that works without login? **[Submit it here](https://nologin.tools/submit)**!\n\n`;
  md += `## Curated Hubs & Empirical Benchmarks\n\n`;
  md += `- **Interactive Discovery & Lab**: [No-Login Tool Finder](https://nologin.tools/finder) · [NoLogin Lab CADES 2.0 Benchmarks](https://nologin.tools/lab) · [2026 Industry Report](https://nologintools.org/reports/state-of-no-login-web-2026)\n`;
  md += `- **Category Hubs**: ${categoryLinks}\n`;
  md += `- **Popular No-Login Alternatives**: [Canva Alternatives](https://nologin.tools/alternative/canva) · [Kapwing Alternatives](https://nologin.tools/alternative/kapwing) · [DevToys Alternatives](https://nologin.tools/alternative/devtoys) · [Photoshop Alternatives](https://nologin.tools/alternative/photoshop) · [ChatGPT Alternatives](https://nologin.tools/alternative/chatgpt)\n`;
  md += `- **Head-to-Head Comparisons**: [IT Tools vs CyberChef](https://nologin.tools/compare/it-tools-vs-cyberchef) · [Excalidraw vs tldraw](https://nologin.tools/compare/excalidraw-vs-tldraw) · [PairDrop vs ShareDrop](https://nologin.tools/compare/pairdrop-vs-sharedrop)\n\n`;

  // Group by category
  const groups = new Map();
  for (const tool of tools) {
    const cat = tool.category || 'Other';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(tool);
  }

  // Output in defined order, then "Other" at the end
  const orderedCategories = [...CATEGORY_ORDER.filter((/** @type {string} */ c) => groups.has(c))];
  if (groups.has('Other')) orderedCategories.push('Other');

  for (const cat of orderedCategories) {
    const catTools = groups.get(cat);
    md += `## ${cat}\n\n`;
    if (cat !== 'Other' && CATEGORY_ORDER.includes(cat)) {
      const catSlug = categoryToSlug(cat);
      md += `> Browse all ${catTools.length} verified ${cat} tools & CADES scores → **[nologin.tools/category/${catSlug}](https://nologin.tools/category/${catSlug})**\n\n`;
    }
    for (const tool of catTools) {
      const star = tool.featured ? ' ★' : '';
      const badge = tool.badge === 'explicit' ? ' 🛡️' : '';
      const repoSuffix = tool.repoUrl ? ` ([Source](${tool.repoUrl})${tool.githubStars != null ? ` ⭐${tool.githubStars}` : ''})` : '';
      const reviewSuffix = tool.slug ? ` · [Lab Review](https://nologin.tools/tool/${tool.slug})` : '';
      md += `- **[${tool.name}${star}${badge}](${tool.url})**${repoSuffix} — ${tool.description || tool.coreTask}${reviewSuffix}\n`;
      md += `  > _No-login task: ${tool.coreTask}_\n`;
    }
    md += `\n`;
  }

  md += `---\n\n`;
  md += `## License\n\n`;
  md += `[![CC0](https://licensebuttons.net/p/zero/1.0/88x31.png)](https://creativecommons.org/publicdomain/zero/1.0/)\n\n`;
  md += `To the extent possible under law, the contributors have waived all copyright and related or neighboring rights to this work. See the [LICENSE](LICENSE) file for details.\n\n`;
  md += `---\n\n`;
  md += `Generated by [nologin.tools](https://nologin.tools) · [Submit a tool](https://nologin.tools/submit)\n`;
  return md;
}

export async function pushToGithub(token, repo, path, content) {
  const url = `https://api.github.com/repos/${repo}/contents/${path}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    'User-Agent': 'NoLoginTools-Exporter/1.0',
  };

  let sha;
  let existingContent;
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 30000);
    const res = await fetch(url, { headers, signal: controller.signal });
    clearTimeout(timeout);
    if (res.ok) {
      const data = await res.json();
      sha = data.sha;
      try {
        existingContent = Buffer.from(data.content, 'base64').toString('utf-8');
      } catch {}
    }
  } catch {}

  if (existingContent !== undefined && existingContent === content) {
    console.log(`[export] ${path} unchanged, skipped push`);
    return { updated: false };
  }

  const committer = { name: 'nologin-bot', email: 'bot@nologin.tools' };
  const body = {
    message: `Update ${path}`,
    content: Buffer.from(content, 'utf-8').toString('base64'),
    committer,
    author: committer,
  };
  if (sha) body.sha = sha;

  const putController = new AbortController();
  const putTimeout = setTimeout(() => putController.abort(), 30000);
  const res = await fetch(url, {
    method: 'PUT',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: putController.signal,
  });
  clearTimeout(putTimeout);

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Failed to push ${path}: ${res.status} ${text.slice(0, 200)}`);
  }

  console.log(`[export] Successfully pushed ${path}`);
  return { updated: true };
}

async function recordExportToD1({ toolCount, filesUpdated, status, errorMessage }) {
  const nowSec = Math.floor(Date.now() / 1000);
  const triggerSource = process.env.GITHUB_ACTIONS === 'true' ? 'cron' : 'manual';
  const filesJson = JSON.stringify(filesUpdated);

  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '1446cafd2b53be9b96d5ec5b0b0c786f';
  const databaseId = '7160f24b-69df-4e43-8c27-ff4f439c007e';

  if (apiToken && accountId) {
    try {
      const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${databaseId}/query`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sql: 'INSERT INTO data_exports (exported_at, tool_count, files_updated, trigger_source, status, error_message) VALUES (?, ?, ?, ?, ?, ?)',
          params: [nowSec, toolCount, filesJson, triggerSource, status, errorMessage || null],
        }),
      });
      if (res.ok) {
        console.log(`[export] Recorded export event (${status}) to D1 via REST API.`);
        return;
      }
    } catch (e) {
      console.warn('[export] REST API record failed, falling back to CLI:', e.message);
    }
  }

  // Fallback via wrangler CLI
  try {
    const errClean = (errorMessage || '').replace(/'/g, "''").slice(0, 500);
    const filesJsonClean = filesJson.replace(/'/g, "''");
    const errField = errorMessage ? `'${errClean}'` : 'NULL';
    execSync(
      `npx wrangler d1 execute nologin-tools-db --remote --command="INSERT INTO data_exports (exported_at, tool_count, files_updated, trigger_source, status, error_message) VALUES (${nowSec}, ${toolCount}, '${filesJsonClean}', '${triggerSource}', '${status}', ${errField});" --yes`,
      { cwd: ROOT_DIR, stdio: 'pipe' }
    );
    console.log(`[export] Recorded export event (${status}) to D1 via wrangler CLI.`);
  } catch (e) {
    console.warn('[export] Could not record export to D1 via CLI:', e.message);
  }
}

async function run() {
  console.log(`[export] Running export-awesome-list (Dry-run: ${isDryRun})...`);

  // Ensure build-data exists
  let buildData;
  try {
    buildData = JSON.parse(readFileSync(BUILD_DATA_PATH, 'utf-8'));
  } catch {
    console.log('[export] build-data.json not found, fetching from D1...');
    execSync('node scripts/fetch-build-data.mjs', { cwd: ROOT_DIR, stdio: 'inherit' });
    buildData = JSON.parse(readFileSync(BUILD_DATA_PATH, 'utf-8'));
  }

  const approvedTools = (buildData.tools || [])
    .filter((t) => t.status === 'approved')
    .sort((a, b) => a.name.localeCompare(b.name));

  console.log(`[export] Found ${approvedTools.length} approved tools to export`);

  const toolsList = buildExportToolsList(approvedTools);

  const toolsJson = JSON.stringify(toolsList, null, 2);
  const readme = generateAwesomeReadme(toolsList);

  if (isDryRun) {
    console.log(`[export] Dry-run: tools.json size = ${toolsJson.length} bytes, README.md size = ${readme.length} bytes`);
    return;
  }

  let token = process.env.PAT_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  if (!token) {
    try {
      token = execSync('gh auth token', { encoding: 'utf8' }).trim();
      if (token) console.log('[export] Using authenticated token via `gh auth token`');
    } catch {}
  }
  if (!token) {
    console.warn('[export] Neither PAT_GITHUB_TOKEN, GITHUB_TOKEN, nor `gh auth token` available. Skipping push to GitHub.');
    return;
  }

  const repo = 'nologin-tools/awesome-nologin-tools';
  const filesUpdated = [];

  try {
    const jsonResult = await pushToGithub(token, repo, 'tools.json', toolsJson);
    if (jsonResult.updated) filesUpdated.push('tools.json');

    const readmeResult = await pushToGithub(token, repo, 'README.md', readme);
    if (readmeResult.updated) filesUpdated.push('README.md');

    console.log(`[export] Completed export: files updated: ${JSON.stringify(filesUpdated)}`);

    // Record export to D1
    await recordExportToD1({
      toolCount: approvedTools.length,
      filesUpdated,
      status: 'success',
    });
  } catch (err) {
    await recordExportToD1({
      toolCount: approvedTools.length,
      filesUpdated: [],
      status: 'error',
      errorMessage: err.message,
    });
    throw err;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  run().catch((err) => {
    console.error(`[export] Error: ${err.message}`);
    process.exit(1);
  });
}
