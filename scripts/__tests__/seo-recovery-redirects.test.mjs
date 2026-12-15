import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isIndexableLocale, INDEXABLE_LOCALES } from '../../src/i18n/config.ts';
import { REDIRECT_MAP } from '../prune-blogs-and-generate-redirects.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

describe('SEO Recovery - Redirects & Content Pruning', () => {
  it('public/_redirects exists and has non-zero size', () => {
    const redirectsPath = resolve(ROOT, 'public/_redirects');
    assert.ok(existsSync(redirectsPath), '_redirects file must exist');
    const content = readFileSync(redirectsPath, 'utf-8');
    assert.ok(content.length > 500, '_redirects must contain rules');
  });

  it('all redirect targets point to existing pillar blog posts', () => {
    for (const [sourceSlug, targetSlug] of Object.entries(REDIRECT_MAP)) {
      const targetFile = resolve(ROOT, `src/content/blog/${targetSlug}.md`);
      assert.ok(existsSync(targetFile), `Target pillar post ${targetSlug}.md must exist for source ${sourceSlug}`);
      assert.notEqual(sourceSlug, targetSlug, 'Source and target must not be identical');
    }
  });

  it('no redirect target is also a source in REDIRECT_MAP (no chains or loops)', () => {
    const sources = new Set(Object.keys(REDIRECT_MAP));
    for (const targetSlug of Object.values(REDIRECT_MAP)) {
      assert.ok(!sources.has(targetSlug), `Target ${targetSlug} should not also be in source redirect list`);
    }
  });

  it('isIndexableLocale allows only en and zh', () => {
    assert.deepEqual([...INDEXABLE_LOCALES], ['en', 'zh']);
    assert.equal(isIndexableLocale('en'), true);
    assert.equal(isIndexableLocale('zh'), true);
    assert.equal(isIndexableLocale('de'), false);
    assert.equal(isIndexableLocale('ja'), false);
    assert.equal(isIndexableLocale('fr'), false);
    assert.equal(isIndexableLocale('es'), false);
    assert.equal(isIndexableLocale('ko'), false);
    assert.equal(isIndexableLocale('pt'), false);
  });

  it('pruned blog collection leaves only high-quality pillar posts with 100% Chinese translation parity', () => {
    const enFiles = readdirSync(resolve(ROOT, 'src/content/blog')).filter(f => f.endsWith('.md')).sort();
    const zhFiles = readdirSync(resolve(ROOT, 'src/content/blog/zh')).filter(f => f.endsWith('.md')).sort();
    assert.equal(enFiles.length, 35, 'Should leave exactly 35 curated pillar posts and tool reviews');
    assert.deepEqual(zhFiles, enFiles, 'All 35 English blog posts must have matching Chinese translations');
  });

  it('public/_redirects redirects to canonical URLs without trailing slash', () => {
    const content = readFileSync(resolve(ROOT, 'public/_redirects'), 'utf-8');
    assert.ok(content.includes('/blog/edit-pdf-without-adobe-free-no-login /blog/edit-pdf-without-installing-anything 301'));
    assert.ok(content.includes('/legal /privacy 301'), 'Must redirect /legal to /privacy');
    assert.ok(content.includes('/tool/monkeetools-surge-sh /tool/monkeetools-pages-dev 301'), 'Must redirect monkeetools-surge-sh');
    assert.ok(!content.includes('/about/ /about 301'), 'Must not create redirect loop on /about/');
    assert.ok(!content.includes('/blog/ /blog 301'), 'Must not create redirect loop on /blog/');
  });

  it('generate-redirects-json.mjs preserves GSC 404 recovery rules idempotently', async () => {
    const { EXTRA_TOOL_CATEGORY_REDIRECTS, generateRedirectsJson } = await import('../generate-redirects-json.mjs');
    const before = readFileSync(resolve(ROOT, 'src/data/redirects.json'), 'utf-8');
    const count = generateRedirectsJson();
    const after = readFileSync(resolve(ROOT, 'src/data/redirects.json'), 'utf-8');
    assert.ok(count > 1000, 'Should generate over 1000 static redirect rules');
    assert.equal(after, before, 'Running generateRedirectsJson() must be idempotent and never wipe recovery entries');

    const redirects = JSON.parse(after);
    assert.equal(redirects['/tool/cleanvideotext-com'], '/category/media');
    assert.equal(redirects['/badge/cleanvideotext-com'], '/category/media');
    assert.equal(redirects['/zh/tool/cleanvideotext-com'], '/zh/category/media');
    assert.equal(redirects['/zh/badge/cleanvideotext-com'], '/zh/category/media');
    assert.equal(redirects['/tool/monkeetools-surge-sh'], '/tool/monkeetools-pages-dev');
    assert.equal(redirects['/badge/huggingface-co-chat'], '/category/ai');

    const validCategories = new Set([
      'ai', 'design', 'writing', 'development', 'productivity',
      'media', 'privacy', 'data', 'communication', 'education', 'finance',
    ]);
    for (const [slug, cat] of Object.entries(EXTRA_TOOL_CATEGORY_REDIRECTS)) {
      assert.ok(validCategories.has(cat), `Category "${cat}" for ${slug} must be a valid canonical category`);
      assert.equal(redirects[`/tool/${slug}`], `/category/${cat}`);
      assert.equal(redirects[`/badge/${slug}`], `/category/${cat}`);
    }

    // Recently delisted tools must be synced across _redirects, redirects.json, and cleared from regression-ledger openAnomalies
    const expectedDelisted = {
      'fwd2-app': 'privacy',
      'extract-express': 'media',
      'kivtools-com': 'development',
      'printstencil-com-pumpkin-painting-stencils-name-stencil': 'design',
      'entityminder-smoke-web-app-em-lookup': 'productivity',
      'perplexity-ai': 'ai',
    };
    const rawRedirectsTxt = readFileSync(resolve(ROOT, 'public/_redirects'), 'utf-8');
    const ledger = JSON.parse(readFileSync(resolve(ROOT, 'src/data/regression-ledger.json'), 'utf-8'));
    for (const [slug, cat] of Object.entries(expectedDelisted)) {
      assert.equal(redirects[`/tool/${slug}`], `/category/${cat}`);
      assert.equal(redirects[`/zh/tool/${slug}`], `/zh/category/${cat}`);
      assert.equal(redirects[`/badge/${slug}`], `/category/${cat}`);
      assert.equal(redirects[`/zh/badge/${slug}`], `/zh/category/${cat}`);
      assert.ok(rawRedirectsTxt.includes(`/tool/${slug} /category/${cat} 301`));
      assert.ok(rawRedirectsTxt.includes(`/zh/badge/${slug} /zh/category/${cat} 301`));
      assert.deepEqual(ledger[slug]?.openAnomalies ?? [], [], `${slug} must not remain in openAnomalies`);
    }
  });
});
