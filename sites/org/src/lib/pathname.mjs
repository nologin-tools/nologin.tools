/**
 * Normalize an Astro URL pathname into a clean extensionless route path.
 *
 * With `build.format = 'file'` and `trailingSlash = 'never'`, static build
 * routes expose `Astro.url.pathname` ending in `.html` (e.g. `/index.html`,
 * `/about.html`, `/reports/state-of-no-login-web-2026.html`), while Cloudflare
 * Pages serves extensionless canonical URLs (`308` redirecting `*.html`).
 *
 * @param {string} pathname
 * @returns {string}
 */
export function normalizePathname(pathname) {
  if (!pathname || pathname === '/') return '/';
  const withoutIndex = pathname.replace(/\/index\.html$/, '/');
  const withoutHtml = withoutIndex.replace(/\.html$/, '');
  return withoutHtml.replace(/\/+$/, '') || '/';
}
