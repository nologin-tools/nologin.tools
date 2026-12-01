import { defineMiddleware } from 'astro:middleware';
import { getBuildDataGeneratedAt, getToolBySlug } from './data/loader';
import { resolveCanonicalRedirect } from './lib/canonical-redirects';

const ISR_CACHE_TTL = 21600; // 6 hours in seconds
const EDGE_HTML_CACHE_TTL = 3600; // 1 hour POP-local Cache API TTL (versioned by build timestamp)
const BUILD_CACHE_STAMP = getBuildDataGeneratedAt();

const NON_DEFAULT_LOCALES = ['zh'];
// Match /tool/slug, /badge/slug, /zh/tool/slug, /zh/badge/slug
const LOCALE_PREFIX = '(?:\\/zh)?';
const ISR_REGEX = new RegExp(`^${LOCALE_PREFIX}\\/(?:tool|badge)\\/[^/]+\\/?$`);

// Paths that should never be redirected
const SKIP_REDIRECT_REGEX = /^\/(api|admin|ssr|_astro)(\/|$)/;
const HAS_EXTENSION_REGEX = /\.\w+$/;
const BOT_REGEX = /Googlebot|bingbot|Baiduspider|YandexBot|DuckDuckBot|Applebot|Sogou|Slurp|facebookexternalhit|Twitterbot|LinkedInBot|Bytespider|ClaudeBot|GPTBot|PerplexityBot|NoLoginTools/i;

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;
  const { pathname } = url;

  // Handle CORS preflight for all /api/ endpoints
  if (request.method === 'OPTIONS' && pathname.startsWith('/api/')) {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  // Unified 1-hop 301 canonical redirect (www -> non-www, trailing slash, retired locales, static redirects, query params)
  const redirectLocation = resolveCanonicalRedirect(url, request.method);
  if (redirectLocation) {
    return new Response(null, {
      status: 301,
      headers: {
        Location: redirectLocation,
        'Cache-Control': 'public, max-age=86400',
      },
    });
  }

  // Accept-Language redirect for paths without locale prefix (Exempt all search engine crawlers & bots)
  const hasRuntimeDb = Boolean((context.locals as any).runtime?.env?.DB);
  const isBot = hasRuntimeDb ? BOT_REGEX.test(request.headers.get('user-agent') || '') : false;

  if (hasRuntimeDb && request.method === 'GET' && !SKIP_REDIRECT_REGEX.test(pathname) && !HAS_EXTENSION_REGEX.test(pathname)) {
    if (!isBot) {
      const firstSegment = pathname.split('/').filter(Boolean)[0];
      const hasLocalePrefix = firstSegment && NON_DEFAULT_LOCALES.includes(firstSegment);

      if (!hasLocalePrefix) {
        // Check lang cookie first
        const cookieHeader = request.headers.get('cookie') || '';
        const langCookie = cookieHeader.match(/(?:^|;\s*)lang=(\w+)/)?.[1];

        let targetLocale: string | null = null;

        if (langCookie && NON_DEFAULT_LOCALES.includes(langCookie)) {
          targetLocale = langCookie;
        } else if (!langCookie) {
          // Parse Accept-Language header
          const acceptLang = request.headers.get('accept-language') || '';
          const preferred = parseAcceptLanguage(acceptLang);
          for (const lang of preferred) {
            const shortLang = lang.split('-')[0].toLowerCase();
            if (NON_DEFAULT_LOCALES.includes(shortLang)) {
              targetLocale = shortLang;
              break;
            }
            if (shortLang === 'en') break; // English is default, no redirect
          }
        }

        if (targetLocale) {
          const redirectUrl = new URL(`/${targetLocale}${pathname === '/' ? '' : pathname}`, url);
          return new Response(null, {
            status: 302,
            headers: {
              Location: redirectUrl.pathname + url.search,
              Vary: 'Accept-Language',
            },
          });
        }
      }
    }
  }

  // Access Cloudflare POP-local Cache API when available (runs AFTER human Accept-Language negotiation
  // so edge-cached HTML gives Googlebot & English visitors ~2ms POP hits without bypassing ZH redirects)
  let cache: Cache | undefined;
  try {
    // @ts-ignore — caches.default is Cloudflare-specific
    cache = typeof caches !== 'undefined' ? (caches as any).default : undefined;
  } catch {
    cache = undefined;
  }

  // Non-ISR paths (homepage, categories, programmatic hubs, blog, static pages, APIs)
  if (request.method !== 'GET' || !isISRPath(pathname)) {
    if (pathname.startsWith('/api/')) {
      const response = await next();
      const newHeaders = new Headers(response.headers);
      newHeaders.set('Access-Control-Allow-Origin', '*');
      return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers: newHeaders,
      });
    }

    const canUseEdgeHtmlCache =
      Boolean(cache) &&
      request.method === 'GET' &&
      url.search === '' &&
      !SKIP_REDIRECT_REGEX.test(pathname) &&
      !PRIVATE_HTML_REGEX.test(pathname) &&
      !HAS_EXTENSION_REGEX.test(pathname);

    const htmlCacheKey = canUseEdgeHtmlCache
      ? buildEdgeCacheKey(url.origin, pathname)
      : undefined;

    if (cache && htmlCacheKey) {
      try {
        const cached = await cache.match(htmlCacheKey);
        if (cached) {
          const cachedResp = new Response(cached.body, {
            status: cached.status,
            statusText: cached.statusText,
            headers: new Headers(cached.headers),
          });
          return withContentLanguage(cachedResp, pathname, { isBot });
        }
      } catch (err) {
        console.error('[html-cache] read error:', err);
      }
    }

    const response = await next();

    if (cache && htmlCacheKey && response.status === 200 && (response.headers.get('content-type') || '').includes('text/html')) {
      storeInEdgeCache(cache, htmlCacheKey, response, pathname, EDGE_HTML_CACHE_TTL, context);
    }

    return withContentLanguage(response, pathname, { isBot });
  }

  // For ISR paths, determine if a pre-rendered static asset exists
  const isrInfo = extractSlugFromISRPath(pathname);
  const existingTool = isrInfo ? getToolBySlug(isrInfo.slug) : undefined;
  const isApprovedStatic = existingTool && existingTool.status === 'approved';

  // If tool is NOT approved or not in build data (e.g. pending, rejected, newly submitted, or unknown),
  // rewrite directly to the SSR route in Worker runtime so Cloudflare Pages / Astro
  // serves the dynamic state (or 301 redirect for rejected badges) instead of a static 404!
  if (!isApprovedStatic && hasRuntimeDb) {
    const ssrPath = rewriteToSSR(pathname);
    try {
      const ssrResponse = await context.rewrite(ssrPath);
      return withContentLanguage(ssrResponse, pathname, { noStore: true });
    } catch (err) {
      console.error('[isr] direct rewrite error:', err);
    }
  }

  // Phase 1: Check Cache API for previously cached ISR/static HTML responses
  const cacheKey = cache ? buildEdgeCacheKey(url.origin, pathname) : undefined;
  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const cachedResp = new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers: new Headers(cached.headers),
        });
        return withContentLanguage(cachedResp, pathname, { isBot });
      }
    } catch (err) {
      console.error('[isr-cache] read error:', err);
    }
  }

  // Phase 2: Try static rendering (will 404 if no static file exists)
  const response = await next();

  // Phase 3: If 404, check env.ASSETS for pre-rendered static HTML or rewrite to SSR fallback route
  if (response.status === 404) {
    const env = (context.locals as any).runtime?.env;
    if (env?.ASSETS) {
      try {
        const cleanUrl = url.toString().replace(/\/+$/, '');
        const asset = await env.ASSETS.fetch(cleanUrl);
        if (asset.status !== 404) {
          if (cache && cacheKey && asset.status === 200) {
            storeInEdgeCache(cache, cacheKey, asset, pathname, EDGE_HTML_CACHE_TTL, context);
          }
          return withContentLanguage(asset, pathname, { isBot });
        }
        const assetIndex = await env.ASSETS.fetch(`${cleanUrl}/index.html`);
        if (assetIndex.status !== 404) {
          if (cache && cacheKey && assetIndex.status === 200) {
            storeInEdgeCache(cache, cacheKey, assetIndex, pathname, EDGE_HTML_CACHE_TTL, context);
          }
          return withContentLanguage(assetIndex, pathname, { isBot });
        }
      } catch (err) {
        console.error('[asset-fetch] error:', err);
      }
    }

    const ssrPath = rewriteToSSR(pathname);
    try {
      let ssrResponse: Response | null = null;
      try {
        ssrResponse = await context.rewrite(ssrPath);
      } catch {
        ssrResponse = null;
      }

      if (ssrResponse && ssrResponse.status >= 300 && ssrResponse.status < 400) {
        return ssrResponse;
      }

      if (ssrResponse && ssrResponse.status === 200) {
        // Phase 4: Cache successful SSR responses
        if (cache && cacheKey) {
          storeInEdgeCache(cache, cacheKey, ssrResponse, pathname, ISR_CACHE_TTL, context);
        }
        return withContentLanguage(ssrResponse, pathname, { isBot });
      }
    } catch (err) {
      console.error('[isr] rewrite error:', err);
    }
    return withContentLanguage(response, pathname, { isBot }); // Return original 404
  }

  if (cache && cacheKey && response.status === 200) {
    storeInEdgeCache(cache, cacheKey, response, pathname, EDGE_HTML_CACHE_TTL, context);
  }

  return withContentLanguage(response, pathname, { isBot });
});

function buildEdgeCacheKey(origin: string, pathname: string): Request {
  const keyUrl = new URL(pathname, origin);
  keyUrl.searchParams.set('__v', BUILD_CACHE_STAMP);
  return new Request(keyUrl.toString(), { method: 'GET' });
}

function storeInEdgeCache(
  cache: Cache,
  cacheKey: Request,
  response: Response,
  pathname: string,
  ttlSeconds: number,
  context: any
): void {
  try {
    const cloned = response.clone();
    const headers = new Headers(cloned.headers);
    headers.set('Cache-Control', `public, max-age=${ttlSeconds}`);
    headers.set('Content-Language', getLocaleFromPath(pathname));

    const cachedResponse = new Response(cloned.body, {
      status: cloned.status,
      statusText: cloned.statusText,
      headers,
    });

    const ctx = (context.locals as any).runtime?.ctx;
    if (ctx?.waitUntil) {
      ctx.waitUntil(cache.put(cacheKey, cachedResponse));
    }
  } catch (err) {
    console.error('[isr-cache] write error:', err);
  }
}

function extractSlugFromISRPath(pathname: string): { type: 'tool' | 'badge'; slug: string } | null {
  const match = pathname.match(/^(?:\/zh)?\/(tool|badge)\/([^/]+)\/?$/);
  if (!match) return null;
  return { type: match[1] as 'tool' | 'badge', slug: match[2] };
}

function getLocaleFromPath(pathname: string): string {
  const firstSegment = pathname.split('/').filter(Boolean)[0];
  if (firstSegment && NON_DEFAULT_LOCALES.includes(firstSegment)) {
    return firstSegment;
  }
  return 'en';
}

const PRIVATE_HTML_REGEX = /^\/(?:admin|api|ssr|(?:zh\/)?submit\/success)(\/|$)/;

function withContentLanguage(
  response: Response,
  pathname: string,
  options?: { noStore?: boolean; isBot?: boolean }
): Response {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }
  const locale = getLocaleFromPath(pathname);
  const headers = new Headers(response.headers);
  headers.set('Content-Language', locale);

  if (options?.noStore || PRIVATE_HTML_REGEX.test(pathname)) {
    headers.set('Cache-Control', 'private, no-cache, no-store, must-revalidate');
  } else if (response.status === 200) {
    const hasLocalePrefix = locale !== 'en';
    if (hasLocalePrefix) {
      // Locale-prefixed paths (/zh/*) never trigger Accept-Language / Cookie redirects,
      // so shared CDN edge caching with stale-while-revalidate is safe.
      headers.set('Cache-Control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
    } else {
      // Unprefixed paths (/, /about, /tool/*) negotiate Accept-Language & Cookie: lang in Worker
      // (while POP-local Cache API inside the Worker still serves bots & English visitors at the edge);
      // prevent shared CDN edge cache before Worker from bypassing human locale redirects.
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
      if (options?.isBot) {
        headers.set('Vary', 'Accept-Language');
      } else {
        headers.set('Vary', 'Accept-Language, Cookie');
      }
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function isISRPath(pathname: string): boolean {
  return ISR_REGEX.test(pathname);
}

/**
 * Rewrite ISR paths to SSR fallback routes.
 * /tool/slug → /ssr/tool/slug
 * /zh/tool/slug → /ssr/zh/tool/slug
 */
function rewriteToSSR(pathname: string): string {
  const firstSegment = pathname.split('/').filter(Boolean)[0];
  if (firstSegment && NON_DEFAULT_LOCALES.includes(firstSegment)) {
    // /zh/tool/slug → /ssr/zh/tool/slug
    return `/ssr${pathname}`;
  }
  // /tool/slug → /ssr/tool/slug
  return pathname.replace(/^\/(tool|badge)\//, '/ssr/$1/');
}

/**
 * Parse Accept-Language header into ordered list of language codes.
 */
function parseAcceptLanguage(header: string): string[] {
  return header
    .split(',')
    .map((part) => {
      const [lang, q] = part.trim().split(';q=');
      return { lang: lang.trim(), q: q ? parseFloat(q) : 1.0 };
    })
    .sort((a, b) => b.q - a.q)
    .map((item) => item.lang);
}
