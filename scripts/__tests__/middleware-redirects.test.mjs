import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  resolveCanonicalRedirect as resolveCanonicalRedirectUrl,
  resolveFinalTarget,
} from '../../src/lib/canonical-redirects.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const SRC_URL_PREFIX = pathToFileURL(resolve(ROOT, 'src') + '/').href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return { url: 'data:text/javascript,export const env = {};', shortCircuit: true };
    }
    if (specifier === 'astro:middleware') {
      return {
        url: 'data:text/javascript,export const defineMiddleware = (fn) => fn;',
        shortCircuit: true,
      };
    }
    if (
      context.parentURL?.startsWith(SRC_URL_PREFIX) &&
      (specifier.startsWith('./') || specifier.startsWith('../')) &&
      !/\.[a-z0-9]+$/i.test(specifier)
    ) {
      const candidateTs = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidateTs))) {
        return nextResolve(candidateTs.href, context);
      }
      const candidateIndexTs = new URL(`${specifier}/index.ts`, context.parentURL);
      if (existsSync(fileURLToPath(candidateIndexTs))) {
        return nextResolve(candidateIndexTs.href, context);
      }
    }
    if (
      context.parentURL?.startsWith(SRC_URL_PREFIX) &&
      specifier === './approved-slugs.json' &&
      !existsSync(resolve(ROOT, 'src/data/approved-slugs.json'))
    ) {
      return {
        url: `data:text/javascript,export default ["excalidraw-com"];`,
        shortCircuit: true,
      };
    }
    if (
      context.parentURL?.startsWith(SRC_URL_PREFIX) &&
      specifier === './build-data.json' &&
      !existsSync(resolve(ROOT, 'src/data/build-data.json'))
    ) {
      const fallback = JSON.stringify({
        generatedAt: '2026-12-07T00:00:00.000Z',
        tools: [
          {
            id: 1,
            slug: 'excalidraw-com',
            name: 'Excalidraw',
            url: 'https://excalidraw.com',
            coreTask: 'Whiteboard',
            status: 'approved',
            submittedAt: '2026-01-01T00:00:00.000Z',
            approvedAt: '2026-01-01T00:00:00.000Z',
            isFeatured: true,
            tags: [{ tagKey: 'category', tagValue: 'Design' }],
            healthChecks: [],
            healthHistory: [],
          },
        ],
      });
      return {
        url: `data:text/javascript,export default ${fallback};`,
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith(SRC_URL_PREFIX) && url.endsWith('.json')) {
      const raw = readFileSync(fileURLToPath(url), 'utf-8');
      return {
        format: 'module',
        source: `export default ${raw};`,
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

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

    // Recently delisted approved tools resolve 1-hop across tool/badge and EN/ZH/retired locales
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/tool/fwd2-app'), '/category/privacy');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/tool/fwd2-app/'), '/zh/category/privacy');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/badge/fwd2-app'), '/category/privacy');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/badge/fwd2-app'), '/zh/category/privacy');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/tool/extract-express'), '/category/media');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/zh/badge/extract-express/'), '/zh/category/media');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/tool/kivtools-com'), '/category/development');
    assert.equal(resolveCanonicalRedirect('https://nologin.tools/de/tool/kivtools-com/'), '/category/development');
    assert.equal(
      resolveCanonicalRedirect('https://nologin.tools/tool/printstencil-com-pumpkin-painting-stencils-name-stencil'),
      '/category/design'
    );
    assert.equal(
      resolveCanonicalRedirect('https://nologin.tools/zh/badge/printstencil-com-pumpkin-painting-stencils-name-stencil'),
      '/zh/category/design'
    );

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
    const middlewareContent = [
      readFileSync(resolve(ROOT, 'src/middleware.ts'), 'utf-8'),
      readFileSync(resolve(ROOT, 'src/lib/edge-routing.ts'), 'utf-8'),
      readFileSync(resolve(ROOT, 'src/entrypoint.ts'), 'utf-8'),
    ].join('\n');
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

  it('runtime createExports in src/entrypoint.ts applies Content-Language, /zh s-maxage, bot Vary, human zh 302, caches.default HIT, and SSR dedup on prerendered & SSR routes', async () => {
    const { createExports } = await import('../../src/entrypoint.ts');
    const { onRequest } = await import('../../src/middleware.ts');

    const store = new Map();
    const mockCache = {
      async match(req) {
        const key = typeof req === 'string' ? req : req.url;
        const hit = store.get(key);
        return hit ? hit.clone() : undefined;
      },
      async put(req, res) {
        const key = typeof req === 'string' ? req : req.url;
        store.set(key, res.clone());
      },
    };

    const previousCaches = globalThis.caches;
    globalThis.caches = { default: mockCache };

    try {
      let assetsFetchCount = 0;
      const staticHtmlPages = new Map([
        ['/', '<!doctype html><html lang="en"><head><title>Home</title></head><body>Home</body></html>'],
        ['/zh', '<!doctype html><html lang="zh"><head><title>首页</title></head><body>首页</body></html>'],
        ['/category/ai', '<!doctype html><html lang="en"><head><title>AI</title></head><body>AI</body></html>'],
        ['/tool/excalidraw-com', '<!doctype html><html lang="en"><head><title>Excalidraw</title></head><body>Excalidraw</body></html>'],
      ]);

      const mockEnv = {
        DB: {},
        ASSETS: {
          async fetch(input) {
            assetsFetchCount++;
            const reqUrl = new URL(typeof input === 'string' ? input : input.url);
            const normPath = reqUrl.pathname === '/' ? '/' : reqUrl.pathname.replace(/\/+$/, '');
            const html = staticHtmlPages.get(normPath);
            if (html) {
              return new Response(html, {
                status: 200,
                headers: {
                  'Content-Type': 'text/html; charset=utf-8',
                  'Cache-Control': 'public, max-age=0, must-revalidate',
                  Vary: 'Accept-Language',
                },
              });
            }
            return new Response('Not Found', { status: 404 });
          },
        },
      };

      const pendingPromises = [];
      const mockCtx = {
        waitUntil(p) {
          pendingPromises.push(p);
        },
      };

      const mockManifest = {
        routes: [],
        assets: new Set(),
        base: '/',
        trailingSlash: 'never',
        buildFormat: 'directory',
        adapterName: '@astrojs/cloudflare',
        hrefRoot: 'file:///',
        pageMap: new Map(),
        serverIslandMap: new Map(),
        serverIslandNameMap: new Map(),
        key: Promise.resolve(null),
        i18n: undefined,
        middleware: undefined,
        actions: undefined,
        checkOrigin: false,
        sessionConfig: undefined,
      };

      const worker = createExports(mockManifest).default;

      // 1. Googlebot on prerendered /: Content-Language: en, Vary: Accept-Language, Cache MISS -> POP cache write
      const botHomeMiss = await worker.fetch(
        new Request('https://nologin.tools/', {
          headers: {
            'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
            'accept-language': 'zh-CN,zh;q=0.9',
          },
        }),
        mockEnv,
        mockCtx
      );
      await Promise.all(pendingPromises.splice(0));
      assert.equal(botHomeMiss.status, 200);
      assert.equal(botHomeMiss.headers.get('content-language'), 'en');
      assert.equal(botHomeMiss.headers.get('cache-control'), 'public, max-age=0, must-revalidate');
      assert.equal(botHomeMiss.headers.get('vary'), 'Accept-Language');
      assert.equal(botHomeMiss.headers.get('x-edge-cache'), 'MISS');
      assert.equal(assetsFetchCount, 1);

      // 2. Second Googlebot hit on /: served from caches.default (env.ASSETS NOT called again!)
      const botHomeHit = await worker.fetch(
        new Request('https://nologin.tools/', {
          headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)' },
        }),
        mockEnv,
        mockCtx
      );
      assert.equal(botHomeHit.status, 200);
      assert.equal(botHomeHit.headers.get('content-language'), 'en');
      assert.equal(botHomeHit.headers.get('vary'), 'Accept-Language');
      assert.equal(botHomeHit.headers.get('x-edge-cache'), 'HIT');
      assert.equal(assetsFetchCount, 1, 'Second hit must come from POP caches.default without hitting env.ASSETS');
      assert.match(await botHomeHit.text(), /Home/);

      // 3. English human hit on / also hits POP cache, receiving Vary: Accept-Language, Cookie
      const enHumanHit = await worker.fetch(
        new Request('https://nologin.tools/', {
          headers: {
            'user-agent': 'Mozilla/5.0 Chrome/125.0',
            'accept-language': 'en-US,en;q=0.9',
          },
        }),
        mockEnv,
        mockCtx
      );
      assert.equal(enHumanHit.status, 200);
      assert.equal(enHumanHit.headers.get('content-language'), 'en');
      assert.equal(enHumanHit.headers.get('vary'), 'Accept-Language, Cookie');
      assert.equal(enHumanHit.headers.get('x-edge-cache'), 'HIT');
      assert.equal(assetsFetchCount, 1);

      // 4. Chinese human on / (even when / is cached in caches.default!) gets 302 -> /zh
      const zhHumanRedirect = await worker.fetch(
        new Request('https://nologin.tools/', {
          headers: {
            'user-agent': 'Mozilla/5.0 Chrome/125.0',
            'accept-language': 'zh-CN,zh;q=0.9,en;q=0.8',
          },
        }),
        mockEnv,
        mockCtx
      );
      assert.equal(zhHumanRedirect.status, 302);
      assert.equal(zhHumanRedirect.headers.get('location'), '/zh');
      assert.equal(zhHumanRedirect.headers.get('vary'), 'Accept-Language');

      // Cookie: lang=zh redirects even when Accept-Language is English; Cookie: lang=en stays on /
      const zhCookieRedirect = await worker.fetch(
        new Request('https://nologin.tools/category/ai', {
          headers: {
            'user-agent': 'Mozilla/5.0 Chrome/125.0',
            'accept-language': 'en-US',
            cookie: 'lang=zh',
          },
        }),
        mockEnv,
        mockCtx
      );
      assert.equal(zhCookieRedirect.status, 302);
      assert.equal(zhCookieRedirect.headers.get('location'), '/zh/category/ai');

      const enCookieOverride = await worker.fetch(
        new Request('https://nologin.tools/', {
          headers: {
            'user-agent': 'Mozilla/5.0 Chrome/125.0',
            'accept-language': 'zh-CN,zh;q=0.9',
            cookie: 'lang=en',
          },
        }),
        mockEnv,
        mockCtx
      );
      assert.equal(enCookieOverride.status, 200);

      // 5. Prerendered /zh gets Content-Language: zh and s-maxage=3600, stale-while-revalidate=86400 + POP cache HIT
      const zhMiss = await worker.fetch(
        new Request('https://nologin.tools/zh', {
          headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
        }),
        mockEnv,
        mockCtx
      );
      await Promise.all(pendingPromises.splice(0));
      assert.equal(zhMiss.status, 200);
      assert.equal(zhMiss.headers.get('content-language'), 'zh');
      assert.equal(
        zhMiss.headers.get('cache-control'),
        'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'
      );
      assert.equal(zhMiss.headers.get('x-edge-cache'), 'MISS');
      assert.equal(assetsFetchCount, 2);

      const zhHit = await worker.fetch(
        new Request('https://nologin.tools/zh', {
          headers: { 'user-agent': 'Mozilla/5.0 Chrome/125.0' },
        }),
        mockEnv,
        mockCtx
      );
      assert.equal(zhHit.status, 200);
      assert.equal(zhHit.headers.get('content-language'), 'zh');
      assert.equal(
        zhHit.headers.get('cache-control'),
        'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400'
      );
      assert.equal(zhHit.headers.get('x-edge-cache'), 'HIT');
      assert.equal(assetsFetchCount, 2);

      // 6. Approved /tool/excalidraw-com hits static asset + POP cache
      const toolMiss = await worker.fetch(
        new Request('https://nologin.tools/tool/excalidraw-com', {
          headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
        }),
        mockEnv,
        mockCtx
      );
      await Promise.all(pendingPromises.splice(0));
      assert.equal(toolMiss.status, 200);
      assert.equal(toolMiss.headers.get('content-language'), 'en');
      assert.equal(toolMiss.headers.get('vary'), 'Accept-Language');
      assert.equal(toolMiss.headers.get('x-edge-cache'), 'MISS');

      const toolHit = await worker.fetch(
        new Request('https://nologin.tools/tool/excalidraw-com', {
          headers: { 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' },
        }),
        mockEnv,
        mockCtx
      );
      assert.equal(toolHit.headers.get('x-edge-cache'), 'HIT');

      // 7. Unapproved ISR tool route dispatches to /ssr/zh/tool/... with { noStore: true }, never caches, and skips duplicate middleware logic
      let middlewareInnerCalls = 0;
      const ssrWorker = createExports(mockManifest, {
        cache: mockCache,
        handleImpl: async (_m, _app, req) => {
          // Simulate Astro invoking src/middleware.ts on SSR route
          return await onRequest(
            {
              request: req,
              url: new URL(req.url),
              locals: { runtime: { env: mockEnv, ctx: mockCtx } },
              rewrite: async () => new Response('unexpected rewrite', { status: 500 }),
            },
            async () => {
              middlewareInnerCalls++;
              return new Response('<html><body>Pending Tool</body></html>', {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              });
            }
          );
        },
      }).default;

      const cacheSizeBeforePending = store.size;
      const pendingZhResp = await ssrWorker.fetch(
        new Request('https://nologin.tools/zh/tool/brand-new-pending-slug'),
        mockEnv,
        mockCtx
      );
      await Promise.all(pendingPromises.splice(0));
      assert.equal(middlewareInnerCalls, 1);
      assert.equal(pendingZhResp.status, 200);
      assert.equal(pendingZhResp.headers.get('content-language'), 'zh');
      assert.equal(pendingZhResp.headers.get('cache-control'), 'private, no-cache, no-store, must-revalidate');
      assert.equal(store.size, cacheSizeBeforePending, 'Pending SSR response must never be written to caches.default');

      // 8. CORS OPTIONS preflight on /api/
      const corsOpt = await worker.fetch(
        new Request('https://nologin.tools/api/v1/tools', { method: 'OPTIONS' }),
        mockEnv,
        mockCtx
      );
      assert.equal(corsOpt.status, 204);
      assert.equal(corsOpt.headers.get('access-control-allow-origin'), '*');
    } finally {
      globalThis.caches = previousCaches;
    }
  });
});
