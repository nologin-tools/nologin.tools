import { getBuildDataGeneratedAt } from '../data/loader';

export const ISR_CACHE_TTL = 21600; // 6 hours in seconds
export const EDGE_HTML_CACHE_TTL = 3600; // 1 hour POP-local Cache API TTL (versioned by build timestamp)
const BUILD_CACHE_STAMP = getBuildDataGeneratedAt();

export const NON_DEFAULT_LOCALES = ['zh'];
export const SKIP_REDIRECT_REGEX = /^\/(api|admin|ssr|_astro)(\/|$)/;
export const HAS_EXTENSION_REGEX = /\.\w+$/;
export const PRIVATE_HTML_REGEX = /^\/(?:admin|api|ssr|(?:zh\/)?submit\/success)(\/|$)/;
export const BOT_REGEX =
  /Googlebot|bingbot|Baiduspider|YandexBot|DuckDuckBot|Applebot|Sogou|Slurp|facebookexternalhit|Twitterbot|LinkedInBot|Bytespider|ClaudeBot|GPTBot|PerplexityBot|NoLoginTools/i;

const ENTRYPOINT_HANDLED_SYMBOL = Symbol.for('nologin.entrypointHandled');

export function markHandledByEntrypoint(request: Request): void {
  Reflect.set(request, ENTRYPOINT_HANDLED_SYMBOL, true);
}

export function isHandledByEntrypoint(request: Request): boolean {
  return Boolean(Reflect.get(request, ENTRYPOINT_HANDLED_SYMBOL));
}

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  return BOT_REGEX.test(userAgent || '');
}

export function handleApiCorsPreflight(request: Request, pathname: string): Response | null {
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
  return null;
}

export function withApiCors(response: Response): Response {
  const newHeaders = new Headers(response.headers);
  newHeaders.set('Access-Control-Allow-Origin', '*');
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: newHeaders,
  });
}

/**
 * Parse Accept-Language header into ordered list of language codes.
 */
export function parseAcceptLanguage(header: string): string[] {
  return header
    .split(',')
    .map((part) => {
      const [lang, q] = part.trim().split(';q=');
      return { lang: lang.trim(), q: q ? parseFloat(q) : 1.0 };
    })
    .sort((a, b) => b.q - a.q)
    .map((item) => item.lang);
}

/**
 * Human Accept-Language / Cookie: lang 302 negotiation on unprefixed GET routes.
 * Exempts search engine / AI crawlers, /api|admin|ssr|_astro, and file extensions.
 */
export function resolveHumanLocaleRedirect(
  request: Request,
  url: URL,
  options: { hasRuntimeDb: boolean; isBot: boolean }
): Response | null {
  const { pathname } = url;
  if (!options.hasRuntimeDb || options.isBot || request.method !== 'GET') {
    return null;
  }
  if (SKIP_REDIRECT_REGEX.test(pathname) || HAS_EXTENSION_REGEX.test(pathname)) {
    return null;
  }

  const firstSegment = pathname.split('/').filter(Boolean)[0];
  const hasLocalePrefix = Boolean(firstSegment && NON_DEFAULT_LOCALES.includes(firstSegment));
  if (hasLocalePrefix) {
    return null;
  }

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

  if (!targetLocale) {
    return null;
  }

  const redirectUrl = new URL(`/${targetLocale}${pathname === '/' ? '' : pathname}`, url);
  return new Response(null, {
    status: 302,
    headers: {
      Location: redirectUrl.pathname + url.search,
      Vary: 'Accept-Language',
    },
  });
}

export function getDefaultEdgeCache(overrideCache?: Cache): Cache | undefined {
  if (overrideCache) return overrideCache;
  try {
    // @ts-ignore — caches.default is Cloudflare-specific
    return typeof caches !== 'undefined' ? (caches as any).default : undefined;
  } catch {
    return undefined;
  }
}

export function canUsePublicEdgeHtmlCache(method: string, url: URL): boolean {
  const { pathname, search } = url;
  return (
    (method === 'GET' || method === 'HEAD') &&
    search === '' &&
    !SKIP_REDIRECT_REGEX.test(pathname) &&
    !PRIVATE_HTML_REGEX.test(pathname) &&
    !HAS_EXTENSION_REGEX.test(pathname)
  );
}

export function buildEdgeCacheKey(
  origin: string,
  pathname: string,
  buildVersion: string = BUILD_CACHE_STAMP
): Request {
  const keyUrl = new URL(pathname, origin);
  keyUrl.searchParams.set('__v', buildVersion);
  return new Request(keyUrl.toString(), { method: 'GET' });
}

export function storeInEdgeCache(
  cache: Cache,
  cacheKey: Request,
  response: Response,
  pathname: string,
  ttlSeconds: number,
  context?: any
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

    const waitUntilTarget =
      typeof context?.waitUntil === 'function'
        ? context
        : (context?.locals as any)?.runtime?.ctx;

    if (typeof waitUntilTarget?.waitUntil === 'function') {
      waitUntilTarget.waitUntil(cache.put(cacheKey, cachedResponse));
    } else {
      void cache.put(cacheKey, cachedResponse).catch((err) => {
        console.error('[edge-cache] async write error:', err);
      });
    }
  } catch (err) {
    console.error('[edge-cache] write error:', err);
  }
}

export function getLocaleFromPath(pathname: string): string {
  const firstSegment = pathname.split('/').filter(Boolean)[0];
  if (firstSegment && NON_DEFAULT_LOCALES.includes(firstSegment)) {
    return firstSegment;
  }
  return 'en';
}

export function withContentLanguage(
  response: Response,
  pathname: string,
  options?: { noStore?: boolean; isBot?: boolean; edgeCache?: 'HIT' | 'MISS' }
): Response {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('text/html')) {
    return response;
  }
  const locale = getLocaleFromPath(pathname);
  const headers = new Headers(response.headers);
  headers.set('Content-Language', locale);
  if (options?.edgeCache) {
    headers.set('X-Edge-Cache', options.edgeCache);
  }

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
