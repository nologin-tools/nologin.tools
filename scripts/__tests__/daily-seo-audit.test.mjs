// @ts-check
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import {
  extractInternalPageLinks,
  isResolvableLocalLink,
  isSitemapIndex,
  normalizeAuditUrl,
  parseSitemapIndexUrls,
  parseStaticRedirects,
  parseSitemapUrls,
  resolveLocalSitemapUrls,
  resolveRemoteSitemapUrls,
  runDiscoveryAudit,
  urlToDistPath,
  validateHtmlSeo,
} from '../daily-seo-audit.mjs';
import {
  buildIndexNowPayload,
  expandLocalSitemapXml,
  expandRemoteSitemapXml,
  extractUrlsFromSitemap,
  pushIndexNow,
  DEFAULT_INDEXNOW_KEY,
} from '../push-indexnow.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

describe('Daily SEO Audit & IndexNow Scheduled Pipeline', () => {
  it('checks real image alt attributes without scanning markup inside data attributes', () => {
    const html = `<button data-prompt="Use <img src=&#34;example.png&#34;> in your page">Copy</button>
      <img src="decorative.png" alt=""><img src="icon.png" alt = icon>`;
    assert.equal(validateHtmlSeo(html, 'https://nologin.tools/').warnings.length, 0);
    const result = validateHtmlSeo(html + '<img src="missing.png">', 'https://nologin.tools/');
    assert.ok(result.warnings.some(warning => warning.includes('1/3 <img>')));
  });

  it('IndexNow key file exists and matches key', () => {
    const keyFilePath = resolve(ROOT, `public/${DEFAULT_INDEXNOW_KEY}.txt`);
    assert.ok(existsSync(keyFilePath), `IndexNow key file ${keyFilePath} must exist`);
    const content = readFileSync(keyFilePath, 'utf-8').trim();
    assert.equal(content, DEFAULT_INDEXNOW_KEY, 'Key file content must match DEFAULT_INDEXNOW_KEY');
  });

  it('buildIndexNowPayload generates standard IndexNow JSON format', () => {
    const urls = ['https://nologin.tools/', 'https://nologin.tools/about/'];
    const payload = buildIndexNowPayload(urls);
    assert.equal(payload.host, 'nologin.tools');
    assert.equal(payload.key, DEFAULT_INDEXNOW_KEY);
    assert.equal(payload.keyLocation, `https://nologin.tools/${DEFAULT_INDEXNOW_KEY}.txt`);
    assert.deepEqual(payload.urlList, urls);
  });

  it('fails IndexNow submission when endpoints reject the payload', async () => {
    const sitemapXml = '<urlset><url><loc>https://nologin.tools/</loc></url></urlset>';
    const failed = await pushIndexNow({
      sitemapXml,
      fetchImpl: async () => new Response('rejected', { status: 500 }),
    });
    assert.equal(failed.success, false);
    assert.equal(failed.successCount, 0);
    assert.equal(failed.endpointResults.length, 2);

    let calls = 0;
    const partial = await pushIndexNow({
      sitemapXml,
      fetchImpl: async () => new Response('', { status: calls++ === 0 ? 202 : 500 }),
    });
    assert.equal(partial.success, false);
    assert.equal(partial.partial, true);
    assert.equal(partial.successCount, 1);
  });

  it('extractUrlsFromSitemap parses sitemap XML correctly', () => {
    const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <url><loc>https://nologin.tools/</loc></url>
        <url><loc>https://nologin.tools/zh</loc></url>
        <url><loc>https://nologin.tools/about</loc></url>
      </urlset>`;
    const urls = extractUrlsFromSitemap(sampleXml);
    assert.equal(urls.length, 3);
    assert.equal(urls[0], 'https://nologin.tools/');
    assert.equal(urls[1], 'https://nologin.tools/zh');
    assert.equal(urls[2], 'https://nologin.tools/about');
  });

  it('parseSitemapUrls extracts URLs identically', () => {
    const sampleXml = `<urlset><url><loc>https://nologin.tools/tool/photopea-com</loc></url></urlset>`;
    const urls = parseSitemapUrls(sampleXml);
    assert.deepEqual(urls, ['https://nologin.tools/tool/photopea-com']);
  });

  it('expands <sitemapindex> transparently in both local and remote modes for audit & IndexNow', async () => {
    const indexXml = `<?xml version="1.0" encoding="UTF-8"?>
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap><loc>https://nologin.tools/sitemap-hubs.xml</loc><lastmod>2026-12-01</lastmod></sitemap>
        <sitemap><loc>https://nologin.tools/sitemap-tools-en.xml</loc><lastmod>2026-12-01</lastmod></sitemap>
      </sitemapindex>`;
    const hubsXml = `<urlset><url><loc>https://nologin.tools/</loc></url><url><loc>https://nologin.tools/category/ai</loc></url></urlset>`;
    const toolsXml = `<urlset><url><loc>https://nologin.tools/tool/excalidraw-com</loc></url><url><loc>https://nologin.tools/category/ai</loc></url></urlset>`;

    assert.equal(isSitemapIndex(indexXml), true);
    assert.equal(isSitemapIndex(hubsXml), false);
    assert.deepEqual(parseSitemapIndexUrls(indexXml), [
      'https://nologin.tools/sitemap-hubs.xml',
      'https://nologin.tools/sitemap-tools-en.xml',
    ]);

    // 1. Local mode expansion on temporary dist directory
    const tempDist = mkdtempSync(join(tmpdir(), 'nologin-sitemap-test-'));
    try {
      writeFileSync(join(tempDist, 'sitemap.xml'), indexXml, 'utf-8');
      writeFileSync(join(tempDist, 'sitemap-hubs.xml'), hubsXml, 'utf-8');
      writeFileSync(join(tempDist, 'sitemap-tools-en.xml'), toolsXml, 'utf-8');

      const expectedDeduplicated = [
        'https://nologin.tools/',
        'https://nologin.tools/category/ai',
        'https://nologin.tools/tool/excalidraw-com',
      ];
      assert.deepEqual(resolveLocalSitemapUrls(join(tempDist, 'sitemap.xml')), expectedDeduplicated);
      assert.deepEqual(expandLocalSitemapXml(indexXml, tempDist), expectedDeduplicated);

      const dryLocal = await pushIndexNow({ dryRun: true, local: true, localDir: tempDist });
      assert.equal(dryLocal.success, true);
      assert.equal(dryLocal.count, 3);
      assert.deepEqual(dryLocal.urls, expectedDeduplicated);
    } finally {
      rmSync(tempDist, { recursive: true, force: true });
    }

    // 2. Remote mode expansion via mocked fetchImpl
    const remoteMap = {
      'https://nologin.tools/sitemap.xml': indexXml,
      'https://nologin.tools/sitemap-hubs.xml': hubsXml,
      'https://nologin.tools/sitemap-tools-en.xml': toolsXml,
    };
    const mockFetch = async (url) => {
      const body = remoteMap[String(url)];
      return body ? new Response(body, { status: 200 }) : new Response('not found', { status: 404 });
    };

    const remoteAuditUrls = await resolveRemoteSitemapUrls('https://nologin.tools/sitemap.xml', { fetchImpl: mockFetch });
    assert.deepEqual(remoteAuditUrls, [
      'https://nologin.tools/',
      'https://nologin.tools/category/ai',
      'https://nologin.tools/tool/excalidraw-com',
    ]);
    const remoteIndexNowUrls = await expandRemoteSitemapXml(indexXml, mockFetch);
    assert.deepEqual(remoteIndexNowUrls, remoteAuditUrls);

    const dryRemote = await pushIndexNow({ dryRun: true, local: false, fetchImpl: mockFetch });
    assert.equal(dryRemote.success, true);
    assert.equal(dryRemote.count, 3);
  });

  it('urlToDistPath resolves root and subpaths to index.html', () => {
    assert.ok(urlToDistPath('https://nologin.tools/').endsWith('dist/index.html'));
    assert.ok(urlToDistPath('https://nologin.tools/about').endsWith('dist/about/index.html'));
    assert.ok(urlToDistPath('https://nologin.tools/zh/about/').endsWith('dist/zh/about/index.html'));
  });

  it('validateHtmlSeo detects valid SEO html and flags invalid ones', () => {
    const validHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Photopea | nologin.tools</title>
          <meta name="description" content="Online photo editor" />
          <link rel="canonical" href="https://nologin.tools/tool/photopea-com" />
          <meta name="robots" content="index, follow" />
          <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"Photopea","applicationCategory":"DesignApplication"}</script>
        </head>
        <body><h1>Photopea</h1></body>
      </html>
    `;

    const validResult = validateHtmlSeo(validHtml, 'https://nologin.tools/tool/photopea-com');
    assert.equal(validResult.errors.length, 0);
    assert.deepEqual(validResult.schemas, ['SoftwareApplication']);

    const brokenHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <!-- Missing title, description, canonical -->
          <meta name="robots" content="noindex, follow" />
          <script type="application/ld+json">{ broken json </script>
        </head>
      </html>
    `;

    const brokenResult = validateHtmlSeo(brokenHtml, 'https://nologin.tools/tool/broken');
    assert.ok(brokenResult.errors.length >= 3, 'Must flag missing title, canonical, and broken json-ld');
  });

  it('treats every locale in the sitemap as indexable and compares canonical values', () => {
    const html = `
      <title>Outil</title>
      <meta name="description" content="Description" />
      <meta name="robots" content="noindex, follow" />
      <link rel="canonical" href="https://nologin.tools/de/tool/wrong" />
      <script type="application/ld+json">{"@context":"https://schema.org","@type":"SoftwareApplication","name":"Outil","applicationCategory":"UtilitiesApplication"}</script>
    `;
    const result = validateHtmlSeo(html, 'https://nologin.tools/de/tool/example');
    assert.ok(result.errors.some(error => error.includes("Unexpected 'noindex'")));
    assert.ok(result.errors.some(error => error.includes('Canonical mismatch')));
  });

  it('normalizes URLs and extracts only checkable internal page links', () => {
    const html = `
      <a href="/about/">About</a>
      <a href="https://nologin.tools/zh/tool/demo?ref=nav#top">Demo</a>
      <a href="/assets/logo.svg">Asset</a>
      <a href="/cdn-cgi/l/email-protection#1234">Protected Email</a>
      <a href="https://example.com/out">External</a>
      <a href="mailto:test@example.com">Email</a>
      <script>const message = \`<a href="/tool/\${result.details.slug}">Runtime link</a>\`;</script>
    `;
    assert.equal(normalizeAuditUrl('https://nologin.tools/about/?x=1#top'), 'https://nologin.tools/about');
    assert.deepEqual(extractInternalPageLinks(html, 'https://nologin.tools/'), [
      'https://nologin.tools/about',
      'https://nologin.tools/zh/tool/demo',
    ]);
  });

  it('parses exact static redirects and resolves their generated destinations', () => {
    const redirects = parseStaticRedirects(`
      # exact recovery route
      /tool/old /about/ 301
      /temporary /about/ 302
      /tool/:slug /tool/:slug 301
      /wild/* /about/ 301
    `);
    assert.deepEqual(Array.from(redirects.entries()), [
      ['/tool/old', '/about/'],
      ['/temporary', '/about/'],
    ]);
    if (existsSync(resolve(ROOT, 'dist/about/index.html'))) {
      assert.equal(isResolvableLocalLink('https://nologin.tools/tool/old', redirects), true);
    }
  });

  it('verifies robots and LLM discovery resources', async () => {
    const bodies = {
      '/robots.txt': 'Sitemap: https://nologin.tools/sitemap.xml\nAllow: /llms.txt\nAllow: /api/og/\nAllow: /api/v1/\n# llms-txt: https://nologin.tools/llms.txt\nGPTBot\nClaudeBot\nPerplexityBot\nGoogle-Extended\nApplebot-Extended\nMeta-ExternalAgent',
      '/llms.txt': '# nologin.tools\n\n## Tools\n- [Photopea](https://nologin.tools/tool/photopea-com)',
      '/llms-full.txt': '# nologin.tools full index\n\n## Full Catalog\n- [Photopea](https://nologin.tools/tool/photopea-com)',
      '/.well-known/ai.txt': 'Allow-Training: yes\nAllow-Inference: yes\nAllow-Citations: yes',
      '/ai/summary.json': '{"name":"nologin.tools","description":"desc"}',
      '/ai/faq.json': '{"faqs":[]}',
      '/ai/service.json': '{"capabilities":[]}',
    };
    const result = await runDiscoveryAudit({
      fetchImpl: async (url) => new Response(bodies[new URL(url).pathname], { status: 200 })
    });
    assert.equal(result.success, true);
    assert.deepEqual(result.errors, []);
  });

  it('daily-seo-audit.yml workflow file exists and has correct daily cron schedule', () => {
    const workflowPath = resolve(ROOT, '.github/workflows/daily-seo-audit.yml');
    assert.ok(existsSync(workflowPath), 'Workflow file must exist');
    const content = readFileSync(workflowPath, 'utf-8');
    assert.ok(content.includes("- cron: '0 3 * * *'"), 'Must declare daily cron at 03:00 UTC');
    assert.ok(content.includes('node scripts/daily-seo-audit.mjs'), 'Must execute daily-seo-audit.mjs');
    assert.ok(content.includes('node scripts/push-indexnow.mjs'), 'Must execute push-indexnow.mjs');
    assert.ok(content.includes('seo-alert'), 'Must use seo-alert label for failure notifications');
  });
});
