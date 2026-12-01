import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  resolveCanonicalRedirect as resolveCanonicalRedirectUrl,
  resolveFinalTarget,
} from '../../src/lib/canonical-redirects.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

describe('Middleware SEO Redirects & Crawler Protection', () => {
  const ALLOWED_QUERY_PATHS = /^\/(?:api|admin|ssr|(?:zh\/)?(?:submit\/success|finder))(\/|$)/;
  const BOT_REGEX = /Googlebot|bingbot|Baiduspider|YandexBot|DuckDuckBot|Applebot|Sogou|Slurp|facebookexternalhit|Twitterbot|LinkedInBot|Bytespider|ClaudeBot|GPTBot|PerplexityBot|NoLoginTools/i;

  function resolveCanonicalRedirect(urlStr, method = 'GET', redirectsOverride) {
    return resolveCanonicalRedirectUrl(new URL(urlStr), method, redirectsOverride);
  }

  it('identifies search engine crawlers and AI bots', () => {
    assert.equal(BOT_REGEX.test('Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'), true);
    assert.equal(BOT_REGEX.test('Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)'), true);
    assert.equal(BOT_REGEX.test('Mozilla/5.0 (compatible; ClaudeBot/1.0; +claudebot@anthropic.com)'), true);
    assert.equal(BOT_REGEX.test('Mozilla/5.0 (compatible; GPTBot/1.0; +https://openai.com/gptbot)'), true);
    assert.equal(BOT_REGEX.test('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'), false);
  });

  it('correctly protects allowed query paths (including /zh/finder and /zh/submit/success) from being stripped', () => {
    assert.equal(ALLOWED_QUERY_PATHS.test('/api/v1/tools'), true);
    assert.equal(ALLOWED_QUERY_PATHS.test('/api/tools'), true);
    assert.equal(ALLOWED_QUERY_PATHS.test('/admin'), true);
    assert.equal(ALLOWED_QUERY_PATHS.test('/finder'), true);
    assert.equal(ALLOWED_QUERY_PATHS.test('/zh/finder'), true);
    assert.equal(ALLOWED_QUERY_PATHS.test('/submit/success'), true);
    assert.equal(ALLOWED_QUERY_PATHS.test('/zh/submit/success'), true);
    assert.equal(ALLOWED_QUERY_PATHS.test('/ssr/tool/abc'), true);

    // Static content pages that should have query params stripped
    assert.equal(ALLOWED_QUERY_PATHS.test('/'), false);
    assert.equal(ALLOWED_QUERY_PATHS.test('/zh'), false);
    assert.equal(ALLOWED_QUERY_PATHS.test('/tool/excalidraw-com'), false);
    assert.equal(ALLOWED_QUERY_PATHS.test('/category/design'), false);
    assert.equal(ALLOWED_QUERY_PATHS.test('/blog/my-post'), false);
  });

  it('resolves multi-condition redirects (www, trailing slash, retired locales, static rules, query params) in a single 1-hop redirect', () => {
    // GSC legacy indexed URLs with trailing slashes and retired locales
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/pt/'), '/');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/es/badge/fffuel-co/'), '/badge/fffuel-co');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/ko/tool/transform-tools/'), '/tool/transform-tools');

    // Combined www + retired locale + pruned blog + trailing slash + query param -> 1-hop
    assert.equal(
      resolveCanonicalRedirect('https://www.nologin.tools/de/blog/edit-pdf-without-adobe-free-no-login/?utm_source=x'),
      'https://nologin.tools/blog/edit-pdf-without-installing-anything'
    );

    // Chinese pruned blog with trailing slash -> 1-hop to Chinese pillar post
    assert.equal(
      resolveCanonicalRedirect('https://nologin.tools/zh/blog/edit-pdf-without-adobe-free-no-login/'),
      '/zh/blog/edit-pdf-without-installing-anything'
    );

    // Query param spider trap on homepage
    assert.equal(
      resolveCanonicalRedirect('https://nologin.tools/?category=Media&sort=newest&offline=Online+Only'),
      '/'
    );

    // Allowed query params on /finder and /zh/finder are preserved
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/finder?q=whiteboard'), null);
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/finder?q=whiteboard'), null);
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/finder/?q=whiteboard'), '/zh/finder?q=whiteboard');
  });

  it('HomePage links to programmatic SEO hubs and prevents duplicate/outbound PageRank dilution', () => {
    const homeContent = readFileSync(resolve(ROOT, 'src/components/HomePage.astro'), 'utf-8');
    assert.ok(homeContent.includes('rel="noopener noreferrer nofollow"'), 'Outbound tool hostname links on HomePage should include nofollow');
    assert.ok(homeContent.includes('/alternative/${alt.slug}'), 'HomePage must link to /alternative/[slug] pages');
    assert.ok(homeContent.includes('/compare/${pair.slug}'), 'HomePage must link to /compare/[slug] pages');
    assert.ok(homeContent.includes('/workflow/${wf.slug}'), 'HomePage must link to /workflow/[slug] pages');
    assert.ok(homeContent.includes('/collection/${col.slug}'), 'HomePage must link to /collection/[slug] pages');
  });

  it('sitemap.xml.ts initializes homepageLastmod accumulator to 2026-01-01 instead of build date', () => {
    const sitemapContent = readFileSync(resolve(ROOT, 'src/pages/sitemap.xml.ts'), 'utf-8');
    assert.ok(!sitemapContent.includes('const staticLastmod = new Date()'), 'Must not stamp staticLastmod with current build time');
    assert.ok(sitemapContent.includes("}, '2026-01-01');"), 'Must initialize reduce accumulator to baseline date');
  });

  it('resolves restored delisted & renamed tools, GSC 404 failures, and automatic /badge/{slug} fallbacks in 1 hop across all locales', () => {
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/tool/convertio-com/'), '/tool/convertio-co');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/tool/convertio-com'), '/zh/tool/convertio-co');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/de/tool/convertio-com/'), '/tool/convertio-co');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/badge/convertio-com'), '/badge/convertio-co');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/tool/archive-today'), '/tool/archive-ph');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/tool/archive-today/'), '/zh/tool/archive-ph');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/tool/svgedit-netlify-app-editor-index-html'), '/category/design');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/ja/tool/quickstart-to/'), '/category/development');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/compare/svgedit-vs-svgomg/'), '/compare/haikei-vs-fffuel');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/compare/svgedit-vs-svgomg'), '/zh/compare/haikei-vs-fffuel');

    // All 3 GSC Nov 28 failed 404 validation URLs resolve in a single 1-hop 301
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/badge/cleanvideotext-com'), '/category/media');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/badge/cleanvideotext-com/'), '/zh/category/media');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/ja/tool/monkeetools-surge-sh'), '/tool/monkeetools-pages-dev');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/fr/badge/huggingface-co-chat'), '/category/ai');
    assert.equal(resolveFinalTarget('/tool/monkeetools-surge-sh'), '/tool/monkeetools-pages-dev');

    // Automatic /badge/{slug} & /zh/badge/{slug} inheritance when only /tool/{slug} is in STATIC_REDIRECTS
    const customMap = {
      '/tool/tool-only-delisted': '/category/ai',
      '/badge/legacy-alias': '/badge/tool-only-delisted',
    };
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/badge/tool-only-delisted', 'GET', customMap), '/category/ai');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/fr/badge/tool-only-delisted/', 'GET', customMap), '/category/ai');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/badge/tool-only-delisted/', 'GET', customMap), '/zh/category/ai');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/es/badge/legacy-alias/', 'GET', customMap), '/category/ai');

    // Genuinely nonexistent slugs are not redirected by static rules
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/tool/nonexistent-xyz'), null);
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/badge/nonexistent-xyz'), null);
  });

  it('pre-renders only approved tools in static [slug].astro routes and guards SSR routes against rejected/pending indexing', () => {
    for (const relPath of [
      'src/pages/tool/[slug].astro',
      'src/pages/[lang]/tool/[slug].astro',
      'src/pages/badge/[slug].astro',
      'src/pages/[lang]/badge/[slug].astro',
    ]) {
      const content = readFileSync(resolve(ROOT, relPath), 'utf-8');
      assert.ok(content.includes('getApprovedTools()'), `${relPath} must use getApprovedTools() in getStaticPaths`);
      assert.ok(!content.includes('getAllTools()'), `${relPath} must not pre-render unverified pending tools via getAllTools()`);
    }

    for (const ssrPath of [
      'src/pages/ssr/tool/[slug].astro',
      'src/pages/ssr/[lang]/tool/[slug].astro',
    ]) {
      const ssrContent = readFileSync(resolve(ROOT, ssrPath), 'utf-8');
      assert.ok(
        ssrContent.includes("tool.status === 'rejected'"),
        `${ssrPath} must return 404 when tool.status === 'rejected'`
      );
    }

    // SSR badge routes redirect rejected tools via 301 to /badge (or localized /zh/badge) while returning 404 when !tool
    const ssrBadgeEn = readFileSync(resolve(ROOT, 'src/pages/ssr/badge/[slug].astro'), 'utf-8');
    assert.ok(ssrBadgeEn.includes('if (!tool)') && ssrBadgeEn.includes('status: 404'), 'ssr/badge/[slug].astro must return 404 for nonexistent tools');
    assert.ok(ssrBadgeEn.includes("if (tool.status === 'rejected')") && ssrBadgeEn.includes('status: 301') && ssrBadgeEn.includes("Location: '/badge'"), 'ssr/badge/[slug].astro must 301 redirect rejected tools to /badge');

    const ssrBadgeLang = readFileSync(resolve(ROOT, 'src/pages/ssr/[lang]/badge/[slug].astro'), 'utf-8');
    assert.ok(ssrBadgeLang.includes('if (!tool)') && ssrBadgeLang.includes('status: 404'), 'ssr/[lang]/badge/[slug].astro must return 404 for nonexistent tools');
    assert.ok(ssrBadgeLang.includes("if (tool.status === 'rejected')") && ssrBadgeLang.includes('status: 301') && ssrBadgeLang.includes("getLocalizedPath('/badge', locale)"), 'ssr/[lang]/badge/[slug].astro must 301 redirect rejected tools to localized /badge');

    const detailContent = readFileSync(resolve(ROOT, 'src/components/ToolDetailPage.astro'), 'utf-8');
    assert.ok(
      detailContent.includes('noindex={!isVerified ||'),
      'ToolDetailPage.astro must set noindex when tool is not verified'
    );
  });

  it('isolates HTML Cache-Control headers across pending SSR rewrites, unprefixed negotiation routes, POP Cache API, and /zh/* static routes', () => {
    const middlewareContent = readFileSync(resolve(ROOT, 'src/middleware.ts'), 'utf-8');
    assert.ok(
      middlewareContent.includes('withContentLanguage(ssrResponse, pathname, { noStore: true })'),
      'Pending/unapproved dynamic SSR rewrites must set { noStore: true } so live review status is never edge-cached'
    );
    assert.ok(
      middlewareContent.includes("headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate')"),
      'Private or pending SSR HTML must receive no-store Cache-Control'
    );
    assert.ok(
      middlewareContent.includes("headers.set('Cache-Control', 'public, max-age=0, must-revalidate')") &&
        middlewareContent.includes("headers.set('Vary', 'Accept-Language, Cookie')"),
      'Unprefixed English routes must avoid s-maxage shared edge caching so Accept-Language & Cookie redirects are never bypassed'
    );
    assert.ok(
      middlewareContent.includes("if (options?.isBot)") &&
        middlewareContent.includes("headers.set('Vary', 'Accept-Language')"),
      'Crawler responses on unprefixed English routes omit Cookie from Vary while POP Cache API serves HTML at the edge'
    );
    assert.ok(
      middlewareContent.includes('buildEdgeCacheKey') && middlewareContent.includes('storeInEdgeCache'),
      'Middleware must cache public 200 HTML in POP-local Cache API keyed by build version for fast Googlebot TTFB'
    );
    assert.ok(
      middlewareContent.includes("headers.set('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400')"),
      'Locale-prefixed /zh/* static HTML routes can safely use s-maxage + stale-while-revalidate'
    );
  });
});
