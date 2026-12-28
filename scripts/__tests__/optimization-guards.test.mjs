// @ts-check
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { isEmergencyOnlyTool, isSitemapTier1Tool } from '../../src/lib/sitemap-tier.mjs';
import { normalizeSubmitterEmail, siteKey } from '../../src/lib/submission-gates-core.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

describe('Sitemap Tier-1 Holdback & Emergency-Only Noindex Gate', () => {
  it('classifies <70 or emergency-only tools as non-indexable and excludes them even if featured/badged', () => {
    const low = { verdictTier: 'emergency-only', productScore: { overall: 55 } };
    assert.equal(isEmergencyOnlyTool(low), true);
    assert.equal(isSitemapTier1Tool({ isFeatured: true, badgeDisplayType: 'explicit' }, low), false);

    const numericLow = { productScore: { overall: 69 } };
    assert.equal(isEmergencyOnlyTool(numericLow), true);
    assert.equal(isSitemapTier1Tool({}, numericLow), false);
  });

  it('includes CADES >= 80, Featured, or explicit-badge tools in Tier-1 sitemap and holds back 70-79 unpromoted tools', () => {
    const score82 = { verdictTier: 'highly-recommended', productScore: { overall: 82 } };
    const score75 = { verdictTier: 'capable-utility', productScore: { overall: 75 } };

    assert.equal(isSitemapTier1Tool({}, score82), true);
    assert.equal(isSitemapTier1Tool({}, score75), false);
    assert.equal(isSitemapTier1Tool({ isFeatured: true }, score75), true);
    assert.equal(isSitemapTier1Tool({ badgeDisplayType: 'explicit' }, score75), true);
    assert.equal(isSitemapTier1Tool({ badgeDisplayType: 'implicit' }, score75), false);
  });
});

describe('Migration 0009: site_key backfill, trigger isolation & D1 query-plan index coverage', () => {
  it('backfills trimmed site_key accurately without touching content_updated_at and activates all hot-path indexes', () => {
    const db = new DatabaseSync(':memory:');
    try {
      const migrationFiles = readdirSync(resolve(ROOT, 'migrations'))
        .filter((f) => f.endsWith('.sql'))
        .sort();

      for (const f of migrationFiles.filter((name) => !name.startsWith('0009_'))) {
        db.exec(readFileSync(resolve(ROOT, 'migrations', f), 'utf8'));
      }

      const urls = [
        ['excalidraw-com', '  https://WWW.Excalidraw.com:443/app?utm_source=x#top  '],
        ['alice-gh-tool', 'https://alice.github.io/Tool-One/index.html?a=1'],
        ['brewpage-root', 'https://brewpage.app/'],
        ['brewpage-user', 'https://brewpage.app/public/nyc9wwdeib'],
      ];
      const ins = db.prepare(
        "INSERT INTO tools (slug, name, url, core_task, status, submitted_at, content_updated_at) VALUES (?, ?, ?, 'Task', 'pending', 1700000000, 123456)"
      );
      for (const [slug, url] of urls) ins.run(slug, slug, url);

      db.exec(readFileSync(resolve(ROOT, 'migrations/0009_d1_read_optimization.sql'), 'utf8'));

      const rows = db.prepare('SELECT slug, url, site_key, content_updated_at FROM tools ORDER BY id').all();
      for (const r of rows) {
        assert.equal(r.site_key, siteKey(String(r.url).trim()), `site_key mismatch for ${r.url}`);
        assert.equal(r.content_updated_at, 123456, `migration 0009 must not misfire tools_content_updated trigger on ${r.slug}`);
      }
      assert.equal(rows.find((r) => r.slug === 'brewpage-root')?.site_key, 'brewpage.app');
      assert.equal(rows.find((r) => r.slug === 'brewpage-user')?.site_key, 'brewpage.app/public');

      const planText = (sql) =>
        db
          .prepare(`EXPLAIN QUERY PLAN ${sql}`)
          .all()
          .map((r) => String(r.detail))
          .join(' | ');

      // Core hot paths
      assert.match(planText("SELECT id FROM tools WHERE site_key = 'excalidraw.com'"), /idx_tools_site_key/);
      assert.match(
        planText("SELECT id FROM tools WHERE submitter_ip_hash = 'abc' AND submitted_at > 100"),
        /idx_tools_ip_submitted/
      );
      assert.match(
        planText("SELECT submitter_email FROM tools WHERE submitter_email = 'alice@gmail.com' AND submitted_at > 100 LIMIT 3"),
        /idx_tools_email_submitted/
      );
      assert.match(
        planText("SELECT submitter_email FROM tools WHERE submitter_email >= 'alice+' AND submitter_email < 'alice,' AND submitted_at > 100 LIMIT 20"),
        /idx_tools_email_submitted/
      );
      assert.match(
        planText("SELECT id FROM tools WHERE status = 'pending' ORDER BY submitted_at ASC, id ASC LIMIT 20"),
        /idx_tools_status_submitted/
      );
      assert.match(
        planText('SELECT tool_id FROM health_checks WHERE checked_at > 100'),
        /idx_health_checks_checked_at/
      );
      assert.match(
        planText("SELECT tool_id FROM tags WHERE tag_key = 'category' AND tag_value = 'AI'"),
        /idx_tags_key_value_tool/
      );
      assert.match(
        planText("SELECT tool_id FROM badge_displays WHERE display_type = 'explicit'"),
        /idx_badge_displays_type_tool/
      );

      // Split queue lookup & covering-index rank plans (regression guards against full pending scan)
      const slugLookupPlan = planText(
        "SELECT t.id FROM tools t LEFT JOIN badge_displays b ON b.tool_id = t.id WHERE t.slug IN ('a', 'b') AND t.status = 'pending' LIMIT 1"
      );
      assert.match(slugLookupPlan, /tools_slug_unique/);
      assert.ok(!slugLookupPlan.includes('idx_tools_status_submitted'), 'slug lookup must not scan all pending tools');

      const siteKeyLookupPlan = planText(
        "SELECT t.id FROM tools t LEFT JOIN badge_displays b ON b.tool_id = t.id WHERE t.site_key = 'excalidraw.com' AND t.status = 'pending' ORDER BY t.submitted_at ASC, t.id ASC LIMIT 1"
      );
      assert.match(siteKeyLookupPlan, /idx_tools_site_key/);

      const rankCoveringPlan = planText(
        "SELECT COUNT(*) AS ahead FROM tools WHERE status = 'pending' AND (submitted_at, id) < (1700000001, 5)"
      );
      assert.match(rankCoveringPlan, /COVERING INDEX idx_tools_status_submitted/);

      // Plus-address email range accuracy check
      const emailIns = db.prepare(
        "INSERT INTO tools (slug, name, url, core_task, status, submitted_at, submitter_email) VALUES (?, ?, ?, 'Task', 'pending', ?, ?)"
      );
      emailIns.run('e1', 'e1', 'https://e1.com', 2000, 'alice@gmail.com');
      emailIns.run('e2', 'e2', 'https://e2.com', 2000, 'alice+tag1@gmail.com');
      emailIns.run('e3', 'e3', 'https://e3.com', 2000, 'alice+tag2@gmail.com');
      emailIns.run('e4', 'e4', 'https://e4.com', 2000, 'alice+tag3@other.com');
      emailIns.run('e5', 'e5', 'https://e5.com', 500, 'alice+old@gmail.com');

      const exact = db
        .prepare("SELECT submitter_email FROM tools WHERE submitter_email = 'alice@gmail.com' AND submitted_at > 1000")
        .all();
      const plus = db
        .prepare("SELECT submitter_email FROM tools WHERE submitter_email >= 'alice+' AND submitter_email < 'alice,' AND submitted_at > 1000")
        .all()
        .filter((r) => normalizeSubmitterEmail(String(r.submitter_email)) === 'alice@gmail.com');
      assert.equal(exact.length + plus.length, 3, 'must count exact + matching-domain +tag aliases within window only');
    } finally {
      db.close();
    }
  });
});

describe('Worker edge routing, static CDN offload & dead-data guards', () => {
  it('entrypoint.ts and middleware.ts do not import heavy data/loader.ts', () => {
    for (const rel of ['src/entrypoint.ts', 'src/middleware.ts']) {
      const src = readFileSync(resolve(ROOT, rel), 'utf8');
      assert.ok(!src.includes('./data/loader'), `${rel} must use lightweight ./data/approved-slugs instead of ./data/loader`);
      assert.ok(src.includes('./data/approved-slugs'), `${rel} must import ./data/approved-slugs`);
    }
  });

  it('public/_routes.json excludes large static extension OTA indexes from Worker routing', () => {
    const routes = JSON.parse(readFileSync(resolve(ROOT, 'public/_routes.json'), 'utf8'));
    assert.ok(routes.exclude.includes('/api/extension-index.json'));
    assert.ok(routes.exclude.includes('/zh/api/extension-index.json'));
  });

  it('tool-editorial.json contains only active EN/ZH locales (no retired 6-locale bloat)', () => {
    const ed = JSON.parse(readFileSync(resolve(ROOT, 'src/data/tool-editorial.json'), 'utf8'));
    const retired = new Set(['ja', 'ko', 'es', 'fr', 'de', 'pt']);
    for (const [slug, entry] of Object.entries(ed)) {
      for (const loc of Object.keys(entry)) {
        assert.ok(!retired.has(loc), `${slug} in tool-editorial.json still contains retired locale "${loc}"`);
      }
    }
  });
});
