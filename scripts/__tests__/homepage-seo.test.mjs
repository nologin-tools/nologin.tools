// @ts-check
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

const HOME_PAGE = resolve(ROOT, 'src/components/HomePage.astro');
const FOOTER = resolve(ROOT, 'src/components/Footer.astro');
const HEADER = resolve(ROOT, 'src/components/Header.astro');
const TOOL_CARD = resolve(ROOT, 'src/components/ToolCard.astro');
const TAG_DEFS_PATH = resolve(ROOT, 'scripts/tag-definitions.json');
const DIST_EN = resolve(ROOT, 'dist/index.html');
const DIST_ZH = resolve(ROOT, 'dist/zh/index.html');

function categoryToSlug(category) {
  return category.toLowerCase().replace(/\s+/g, '-');
}

function extractAnchorTags(html) {
  const cleanHtml = html
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');
  return [...cleanHtml.matchAll(/<a\b([^>]*)>/gi)].map((m) => {
    const attrs = m[1];
    const href = (attrs.match(/\bhref=["']([^"']+)["']/i) || [])[1] || '';
    const rel = (attrs.match(/\brel=["']([^"']+)["']/i) || [])[1] || '';
    return { raw: m[0], href, rel };
  });
}

describe('Homepage Pyramid Architecture & Outbound Link Hygiene (Unit)', () => {
  it('HomePage.astro slices category tools into Top 8 Pyramid Hubs and preserves full catalog stats', () => {
    const content = readFileSync(HOME_PAGE, 'utf-8');

    assert.ok(content.includes('const TOP_TOOLS_PER_CATEGORY = 8;'), 'Must cap inline tools per category to Top 8');
    assert.ok(content.includes('group.tools.slice(0, TOP_TOOLS_PER_CATEGORY)'), 'Must slice category tools to TOP_TOOLS_PER_CATEGORY');
    assert.ok(content.includes('const totalTools = allTools.length;'), 'Must preserve full approved catalog count in Hero');
    assert.ok(content.includes('hideHeader'), 'Must preserve hideHeader convention on Layout');
    assert.ok(
      content.includes("getLocalizedPath(`/category/${categoryToSlug(group.category)}`, locale)"),
      'Must link category hubs via getLocalizedPath + categoryToSlug'
    );
    assert.ok(
      content.includes("isOther\n          ? getLocalizedPath('/finder', locale)"),
      "Must route 'Other' category overflow safely to /finder instead of non-existent /category/other"
    );
  });

  it('HomePage.astro, Footer.astro, Header.astro, and ToolCard.astro enforce outbound rel & locale hygiene', () => {
    const home = readFileSync(HOME_PAGE, 'utf-8');
    const footer = readFileSync(FOOTER, 'utf-8');
    const header = readFileSync(HEADER, 'utf-8');
    const toolCard = readFileSync(TOOL_CARD, 'utf-8');

    // Outbound third-party links carry nofollow + noopener + noreferrer
    assert.ok(
      home.includes('rel="noopener noreferrer nofollow"'),
      'HomePage tool hostname and Chrome Web Store links must include rel="noopener noreferrer nofollow"'
    );
    assert.ok(
      /<a[^>]*href=\{CHROME_STORE_URL\}[^>]*rel="[^"]*\bnofollow\b[^"]*"/.test(home),
      'Chrome Web Store CTA on HomePage must carry nofollow'
    );
    assert.ok(
      /<a[^>]*href="https:\/\/github\.com\/nologin-tools"[\s\S]*?rel="[^"]*\bnofollow\b[^"]*"/.test(footer),
      'Footer GitHub link must carry nofollow'
    );
    assert.ok(
      /<a[^>]*href="https:\/\/x\.com\/nologin_tools"[\s\S]*?rel="[^"]*\bnofollow\b[^"]*"/.test(footer),
      'Footer X/Twitter link must carry nofollow'
    );

    // Organization authority links to https://nologintools.org MUST remain followed
    for (const [label, src] of [
      ['HomePage.astro', home],
      ['Footer.astro', footer],
    ]) {
      const orgLinks = [...src.matchAll(/<a\b[^>]*href="https:\/\/nologintools\.org[^"]*"[^>]*>/g)].map((m) => m[0]);
      assert.ok(orgLinks.length >= 1, `${label} must link to https://nologintools.org`);
      for (const tag of orgLinks) {
        assert.ok(!/\bnofollow\b/i.test(tag), `${label} link to nologintools.org must remain followed: ${tag}`);
        assert.ok(/\bnoopener\b/i.test(tag), `${label} link to nologintools.org must include rel="noopener": ${tag}`);
      }
    }

    // Zero plain http:// links across owned components (ignore regex literal ^http:\/\/)
    for (const [label, src] of [
      ['HomePage.astro', home],
      ['Footer.astro', footer],
      ['Header.astro', header],
      ['ToolCard.astro', toolCard],
    ]) {
      assert.ok(!/href=["']http:\/\//i.test(src), `${label} must not contain plain http:// hrefs`);
    }

    // ToolCard.astro localizes /tool/{slug}
    assert.ok(
      toolCard.includes('getLocalizedPath(`/tool/${slug}`, locale)'),
      'ToolCard.astro must localize /tool/${slug} with getLocalizedPath'
    );
  });
});

describe('Homepage Built HTML SEO Budget & Crawlability (dist/)', () => {
  const tagDefs = JSON.parse(readFileSync(TAG_DEFS_PATH, 'utf-8'));
  const categoryValues = tagDefs.find((d) => d.key === 'category')?.values || [];

  it('built dist/index.html and dist/zh/index.html are each < 350,000 bytes', (t) => {
    if (!existsSync(DIST_EN) || !existsSync(DIST_ZH)) {
      t.skip('dist/index.html or dist/zh/index.html not present; run pnpm build first');
      return;
    }

    const enBytes = Buffer.byteLength(readFileSync(DIST_EN, 'utf-8'), 'utf-8');
    const zhBytes = Buffer.byteLength(readFileSync(DIST_ZH, 'utf-8'), 'utf-8');

    assert.ok(enBytes < 350_000, `dist/index.html must be < 350,000 bytes (actual: ${enBytes})`);
    assert.ok(zhBytes < 350_000, `dist/zh/index.html must be < 350,000 bytes (actual: ${zhBytes})`);
  });

  it('total <a count on dist/index.html and dist/zh/index.html is < 400', (t) => {
    if (!existsSync(DIST_EN) || !existsSync(DIST_ZH)) {
      t.skip('dist/index.html or dist/zh/index.html not present; run pnpm build first');
      return;
    }

    for (const [label, filePath] of [
      ['dist/index.html', DIST_EN],
      ['dist/zh/index.html', DIST_ZH],
    ]) {
      const html = readFileSync(filePath, 'utf-8');
      const rawAnchorCount = (html.match(/<a\s/gi) || []).length;
      assert.ok(rawAnchorCount < 400, `${label} must have < 400 <a tags (actual: ${rawAnchorCount})`);
    }
  });

  it('every one of the 11 TAG_DEFINITIONS categories has a crawlable /category/{slug} link on / and /zh', (t) => {
    if (!existsSync(DIST_EN) || !existsSync(DIST_ZH)) {
      t.skip('dist/index.html or dist/zh/index.html not present; run pnpm build first');
      return;
    }

    assert.equal(categoryValues.length, 11, 'TAG_DEFINITIONS must define 11 categories');

    const enAnchors = extractAnchorTags(readFileSync(DIST_EN, 'utf-8'));
    const zhAnchors = extractAnchorTags(readFileSync(DIST_ZH, 'utf-8'));
    const enHrefs = new Set(enAnchors.map((a) => a.href));
    const zhHrefs = new Set(zhAnchors.map((a) => a.href));

    for (const cat of categoryValues) {
      const slug = categoryToSlug(cat);
      assert.ok(enHrefs.has(`/category/${slug}`), `dist/index.html missing crawlable link to /category/${slug}`);
      assert.ok(zhHrefs.has(`/zh/category/${slug}`), `dist/zh/index.html missing crawlable link to /zh/category/${slug}`);
    }

    assert.ok(!enHrefs.has('/category/other'), 'dist/index.html must not link to non-existent /category/other');
    assert.ok(!zhHrefs.has('/zh/category/other'), 'dist/zh/index.html must not link to non-existent /zh/category/other');
  });

  it('zero http:// (non-https) links exist on built homepages and external rel rules hold', (t) => {
    if (!existsSync(DIST_EN) || !existsSync(DIST_ZH)) {
      t.skip('dist/index.html or dist/zh/index.html not present; run pnpm build first');
      return;
    }

    for (const [label, filePath] of [
      ['dist/index.html', DIST_EN],
      ['dist/zh/index.html', DIST_ZH],
    ]) {
      const html = readFileSync(filePath, 'utf-8');
      const anchors = extractAnchorTags(html);

      for (const a of anchors) {
        assert.ok(!/^http:\/\//i.test(a.href), `${label} contains plain http:// link: ${a.raw}`);

        if (/^https:\/\//i.test(a.href) && !a.href.startsWith('https://nologin.tools')) {
          if (a.href.startsWith('https://nologintools.org')) {
            assert.ok(
              !/\bnofollow\b/i.test(a.rel),
              `${label} org authority link must remain followed: ${a.raw}`
            );
            assert.ok(
              /\bnoopener\b/i.test(a.rel),
              `${label} org authority link must include noopener: ${a.raw}`
            );
          } else {
            assert.ok(
              /\bnofollow\b/i.test(a.rel),
              `${label} third-party external link missing rel="nofollow": ${a.raw}`
            );
            assert.ok(
              /\bnoopener\b/i.test(a.rel),
              `${label} third-party external link missing rel="noopener": ${a.raw}`
            );
          }
        }
      }

      // Also assert zero plain http:// URLs anywhere in HTML outside standard W3C namespace URIs
      const plainHttpMatches = (html.match(/http:\/\/[^\s"'<>]+/gi) || []).filter(
        (u) => !u.startsWith('http://www.w3.org/')
      );
      assert.deepEqual(plainHttpMatches, [], `${label} must have zero plain http:// URLs`);
    }
  });
});
