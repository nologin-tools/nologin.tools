import { App } from 'astro/app';
import type { SSRManifest } from 'astro/app';
import { handle } from '@astrojs/cloudflare/handler';
import { resolveCanonicalRedirect, resolveFinalTarget } from './lib/canonical-redirects';
import { getToolBySlug } from './data/loader';
import {
  EDGE_HTML_CACHE_TTL,
  buildEdgeCacheKey,
  canUsePublicEdgeHtmlCache,
  getDefaultEdgeCache,
  handleApiCorsPreflight,
  isBotUserAgent,
  markHandledByEntrypoint,
  resolveHumanLocaleRedirect,
  storeInEdgeCache,
  withApiCors,
  withContentLanguage,
} from './lib/edge-routing';

export { resolveCanonicalRedirect, resolveFinalTarget };

export interface EntrypointRuntimeOptions {
  handleImpl?: typeof handle;
  cache?: Cache;
}

export function createExports(manifest: SSRManifest, options?: EntrypointRuntimeOptions) {
  const app = new App(manifest);
  const handleRequest = options?.handleImpl ?? handle;

  const fetch = async (request: Request, env: any, context: any) => {
    const url = new URL(request.url);
    const { pathname } = url;

    // a) Handle CORS preflight for all /api/ endpoints
    const corsPreflight = handleApiCorsPreflight(request, pathname);
    if (corsPreflight) {
      return corsPreflight;
    }

    // b) Unified 1-hop 301 canonical redirect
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

    // c) Human Accept-Language / Cookie: lang 302 redirect on unprefixed GET routes
    //    (exempting crawlers, /api|admin|ssr|_astro, and file extensions)
    const hasRuntimeDb = Boolean(env?.DB);
    const isBot = isBotUserAgent(request.headers.get('user-agent'));
    const localeRedirect = resolveHumanLocaleRedirect(request, url, { hasRuntimeDb, isBot });
    if (localeRedirect) {
      return localeRedirect;
    }

    // For ISR paths (/tool/slug, /badge/slug, /zh/tool/slug, /zh/badge/slug) where the tool is not
    // pre-rendered as an approved static page, dispatch directly to the SSR fallback route with
    // { noStore: true } so live pending/rejected review state is never edge-cached.
    if (request.method === 'GET' || request.method === 'HEAD') {
      const isrMatch = pathname.match(/^(?:\/(zh))?\/(tool|badge)\/([^/]+)$/);
      if (isrMatch) {
        const [, localePrefix, routeType, slug] = isrMatch;
        const existingTool = getToolBySlug(slug);
        const isApprovedStatic = Boolean(existingTool && existingTool.status === 'approved');
        if (!isApprovedStatic && hasRuntimeDb) {
          const ssrUrl = new URL(request.url);
          ssrUrl.pathname = localePrefix
            ? `/ssr/${localePrefix}/${routeType}/${slug}`
            : `/ssr/${routeType}/${slug}`;
          const ssrRequest = new Request(ssrUrl.toString(), request);
          markHandledByEntrypoint(ssrRequest);
          const ssrResponse = await handleRequest(manifest, app, ssrRequest, env, context);
          return withContentLanguage(ssrResponse, pathname, { noStore: true, isBot });
        }
      }
    }

    // d) POP-local Cache API read BEFORE calling handle()/env.ASSETS (after human locale negotiation)
    const cache = getDefaultEdgeCache(options?.cache);
    const useEdgeCache = Boolean(cache) && canUsePublicEdgeHtmlCache(request.method, url);
    const htmlCacheKey = useEdgeCache ? buildEdgeCacheKey(url.origin, pathname) : undefined;

    if (cache && htmlCacheKey) {
      try {
        const cached = await cache.match(htmlCacheKey);
        if (cached) {
          const cachedBody =
            request.method === 'HEAD'
              ? null
              : typeof cached.clone === 'function'
                ? cached.clone().body
                : cached.body;
          const cachedResp = new Response(cachedBody, {
            status: cached.status,
            statusText: cached.statusText,
            headers: new Headers(cached.headers),
          });
          return withContentLanguage(cachedResp, pathname, { isBot, edgeCache: 'HIT' });
        }
      } catch (err) {
        console.error('[edge-cache] read error:', err);
      }
    }

    // Dispatch to Astro Cloudflare runtime handler (prerendered env.ASSETS or SSR routes)
    markHandledByEntrypoint(request);
    const response = await handleRequest(manifest, app, request, env, context);

    if (pathname.startsWith('/api/')) {
      return withApiCors(response);
    }

    const isCacheableHtml =
      Boolean(cache && htmlCacheKey) &&
      request.method === 'GET' &&
      response.status === 200 &&
      (response.headers.get('content-type') || '').includes('text/html');

    if (cache && htmlCacheKey && isCacheableHtml) {
      storeInEdgeCache(cache, htmlCacheKey, response, pathname, EDGE_HTML_CACHE_TTL, context);
      return withContentLanguage(response, pathname, { isBot, edgeCache: 'MISS' });
    }

    // e) Apply Content-Language, Cache-Control, and Vary headers on HTML responses
    return withContentLanguage(response, pathname, { isBot });
  };

  return { default: { fetch } };
}
