import staticRedirectsData from '../data/redirects.json' with { type: 'json' };

const STATIC_REDIRECTS: Record<string, string> = staticRedirectsData as Record<string, string>;

const RETIRED_LOCALES = ['ja', 'ko', 'es', 'fr', 'de', 'pt'];
const SKIP_REDIRECT_REGEX = /^\/(api|admin|ssr|_astro)(\/|$)/;
const HAS_EXTENSION_REGEX = /\.\w+$/;
const ALLOWED_QUERY_PATHS = /^\/(?:api|admin|ssr|(?:zh\/)?(?:submit\/success|finder))(\/|$)/;

/**
 * Resolve target through any redirect chains to ensure clean 1-hop redirects.
 */
export function resolveFinalTarget(initialTarget: string): string {
  let target = initialTarget;
  let hops = 0;
  while (STATIC_REDIRECTS[target] && hops < 5) {
    target = STATIC_REDIRECTS[target];
    hops++;
  }
  return target;
}

/**
 * If a badge path (/badge/{slug} or /zh/badge/{slug}) lacks a direct static redirect entry
 * (or chained to a delisted tool's badge), inherit the corresponding /tool/{slug} redirect target
 * (localized to /zh/... when incoming was /zh/badge/{slug} and target supports /zh).
 */
function resolveBadgeFallbackTarget(path: string, redirects: Record<string, string> = STATIC_REDIRECTS): string | null {
  const badgeMatch = path.match(/^(?:\/(zh))?\/badge\/([^/]+)$/);
  if (!badgeMatch) return null;

  const [, zhPrefix, slug] = badgeMatch;
  const zhToolTarget = zhPrefix ? redirects[`/zh/tool/${slug}`] : undefined;
  const enToolTarget = redirects[`/tool/${slug}`];
  const fallbackRaw = zhToolTarget || enToolTarget;
  if (!fallbackRaw) return null;

  let resolved = fallbackRaw;
  let hops = 0;
  while (redirects[resolved] && hops < 5) {
    resolved = redirects[resolved];
    hops++;
  }
  if (resolved.length > 1 && resolved.endsWith('/')) {
    resolved = resolved.replace(/\/+$/, '') || '/';
  }

  if (zhPrefix && !zhToolTarget && resolved.startsWith('/') && !SKIP_REDIRECT_REGEX.test(resolved)) {
    resolved = resolved === '/'
      ? '/zh'
      : resolved === '/zh' || resolved.startsWith('/zh/')
        ? resolved
        : `/zh${resolved}`;
  }

  return resolved;
}

/**
 * Compute the final 1-hop canonical redirect target for any incoming URL and HTTP method.
 * Combines www -> non-www, trailing-slash removal, retired locale consolidation,
 * static dictionary redirects (including automatic /badge/{slug} -> /tool/{slug} target inheritance),
 * and extraneous query parameter stripping into a single hop.
 */
export function resolveCanonicalRedirect(
  url: URL,
  method: string,
  redirectsOverride?: Record<string, string>
): string | null {
  const redirects = redirectsOverride ?? STATIC_REDIRECTS;
  const { pathname, hostname, search } = url;
  const isSafeMethod = method === 'GET' || method === 'HEAD';
  const isWww = hostname === 'www.nologin.tools' && !pathname.startsWith('/api/');

  if (pathname.startsWith('/api/')) {
    return null;
  }

  if (!isSafeMethod || SKIP_REDIRECT_REGEX.test(pathname) || HAS_EXTENSION_REGEX.test(pathname)) {
    if (isWww) {
      return `https://nologin.tools${pathname}${search}`;
    }
    return null;
  }

  let targetPath = pathname;

  // 1. Strip trailing slashes (except root '/')
  if (targetPath.length > 1 && targetPath.endsWith('/')) {
    targetPath = targetPath.replace(/\/+$/, '') || '/';
  }

  // 2. Consolidate retired locales (ja, ko, es, fr, de, pt) -> English canonical path
  const firstSegment = targetPath.split('/').filter(Boolean)[0];
  if (firstSegment && RETIRED_LOCALES.includes(firstSegment)) {
    const remainder = targetPath.slice(firstSegment.length + 1) || '/';
    targetPath = remainder === '/' ? '/' : remainder.replace(/\/+$/, '');
  }

  // 3. Resolve static 301 redirects (pruned blogs, delisted tools, renamed tools, legal)
  const rawStaticTarget = redirects[targetPath] || redirects[pathname];
  if (rawStaticTarget) {
    let resolved = rawStaticTarget;
    let hops = 0;
    while (redirects[resolved] && hops < 5) {
      resolved = redirects[resolved];
      hops++;
    }
    targetPath = resolved;
    if (targetPath.length > 1 && targetPath.endsWith('/')) {
      targetPath = targetPath.replace(/\/+$/, '') || '/';
    }
  }

  // 3b. Automatically resolve /badge/{slug} & /zh/badge/{slug} when /tool/{slug} is redirected
  const badgeFallback = resolveBadgeFallbackTarget(targetPath, redirects);
  if (badgeFallback) {
    targetPath = badgeFallback;
  }

  // 4. Strip extraneous query parameters unless path explicitly allows them
  const targetSearch = ALLOWED_QUERY_PATHS.test(targetPath) ? search : '';

  if (isWww || targetPath !== pathname || targetSearch !== search) {
    return isWww
      ? `https://nologin.tools${targetPath}${targetSearch}`
      : `${targetPath}${targetSearch}`;
  }

  return null;
}
