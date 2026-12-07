import { defineMiddleware } from 'astro:middleware';
import { getToolBySlug } from './data/loader';
import { resolveCanonicalRedirect } from './lib/canonical-redirects';
import {
  EDGE_HTML_CACHE_TTL,
  ISR_CACHE_TTL,
  NON_DEFAULT_LOCALES,
  buildEdgeCacheKey,
  canUsePublicEdgeHtmlCache,
  getDefaultEdgeCache,
  handleApiCorsPreflight,
  isBotUserAgent,
  isHandledByEntrypoint,
  resolveHumanLocaleRedirect,
  storeInEdgeCache,
  withApiCors,
  withContentLanguage,
} from './lib/edge-routing';

// Match /tool/slug, /badge/slug, /zh/tool/slug, /zh/badge/slug
const LOCALE_PREFIX = '(?:\\/zh)?';
const ISR_REGEX = new RegExp(`^${LOCALE_PREFIX}\\/(?:tool|badge)\\/[^/]+\\/?$`);

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;

  // Avoid double-executing edge redirects, locale negotiation, POP caching, and HTML headers
  // when Cloudflare Pages Worker src/entrypoint.ts already wraps this request.
  if (isHandledByEntrypoint(request)) {
    return next();
  }

  const { pathname } = url;

  // Handle CORS preflight for all /api/ endpoints
  const corsPreflight = handleApiCorsPreflight(request, pathname);
  if (corsPreflight) {
    return corsPreflight;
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
  const isBot = hasRuntimeDb ? isBotUserAgent(request.headers.get('user-agent')) : false;
  const localeRedirect = resolveHumanLocaleRedirect(request, url, { hasRuntimeDb, isBot });
  if (localeRedirect) {
    return localeRedirect;
  }

  // Access Cloudflare POP-local Cache API when available
  const cache = getDefaultEdgeCache();

  // Non-ISR paths (homepage, categories, programmatic hubs, blog, static pages, APIs)
  if (request.method !== 'GET' || !isISRPath(pathname)) {
    if (pathname.startsWith('/api/')) {
      const response = await next();
      return withApiCors(response);
    }

    const canUseEdgeHtmlCache =
      Boolean(cache) && request.method === 'GET' && canUsePublicEdgeHtmlCache(request.method, url);
    const htmlCacheKey = canUseEdgeHtmlCache ? buildEdgeCacheKey(url.origin, pathname) : undefined;

    if (cache && htmlCacheKey) {
      try {
        const cached = await cache.match(htmlCacheKey);
        if (cached) {
          const cachedResp = new Response(cached.body, {
            status: cached.status,
            statusText: cached.statusText,
            headers: new Headers(cached.headers),
          });
          return withContentLanguage(cachedResp, pathname, { isBot, edgeCache: 'HIT' });
        }
      } catch (err) {
        console.error('[html-cache] read error:', err);
      }
    }

    const response = await next();

    if (
      cache &&
      htmlCacheKey &&
      response.status === 200 &&
      (response.headers.get('content-type') || '').includes('text/html')
    ) {
      storeInEdgeCache(cache, htmlCacheKey, response, pathname, EDGE_HTML_CACHE_TTL, context);
      return withContentLanguage(response, pathname, { isBot, edgeCache: 'MISS' });
    }

    return withContentLanguage(response, pathname, { isBot });
  }

  // For ISR paths, determine if a pre-rendered static asset exists
  const isrInfo = extractSlugFromISRPath(pathname);
  const existingTool = isrInfo ? getToolBySlug(isrInfo.slug) : undefined;
  const isApprovedStatic = existingTool && existingTool.status === 'approved';

  // If tool is NOT approved or not in build data (e.g. pending, rejected, newly submitted, or unknown),
  // rewrite directly to the SSR route in Worker runtime so dynamic review status is never edge-cached.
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
        return withContentLanguage(cachedResp, pathname, { isBot, edgeCache: 'HIT' });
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
        if (cache && cacheKey) {
          storeInEdgeCache(cache, cacheKey, ssrResponse, pathname, ISR_CACHE_TTL, context);
        }
        return withContentLanguage(ssrResponse, pathname, { isBot });
      }
    } catch (err) {
      console.error('[isr] rewrite error:', err);
    }
    return withContentLanguage(response, pathname, { isBot });
  }

  if (cache && cacheKey && response.status === 200) {
    storeInEdgeCache(cache, cacheKey, response, pathname, EDGE_HTML_CACHE_TTL, context);
  }

  return withContentLanguage(response, pathname, { isBot });
});

function extractSlugFromISRPath(pathname: string): { type: 'tool' | 'badge'; slug: string } | null {
  const match = pathname.match(/^(?:\/zh)?\/(tool|badge)\/([^/]+)\/?$/);
  if (!match) return null;
  return { type: match[1] as 'tool' | 'badge', slug: match[2] };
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
    return `/ssr${pathname}`;
  }
  return pathname.replace(/^\/(tool|badge)\//, '/ssr/$1/');
}
