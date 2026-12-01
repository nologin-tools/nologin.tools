import { DEFAULT_LOCALE, INDEXABLE_LOCALES, type Locale } from '../i18n/config';
import { getLocalizedPath } from '../i18n/utils';

export const SITEMAP_PARTS = ['hubs', 'blog', 'tools-en', 'tools-zh'] as const;
export type SitemapPart = (typeof SITEMAP_PARTS)[number];

export interface SitemapPage {
  url: string;
  priority: string;
  changefreq: string;
  lastmod?: string;
  lastmodByLocale?: Partial<Record<Locale, string>>;
  /** Optional locale availability for hreflang expansion */
  availableLocales?: Set<Locale>;
  /** If true, this is a blog post page (locale availability may be limited) */
  isBlogPost?: boolean;
  /** Optional real image URL for image sitemap extension (never synthetic OG text cards) */
  imageUrl?: string;
}

export interface SitemapEntry {
  url: string;
  priority: string;
  changefreq: string;
  lastmod?: string;
  /** The English path (used for hreflang generation) */
  englishPath: string;
  /** Available locales for hreflang (undefined = all locales) */
  availableLocales?: Set<Locale>;
  /** Optional real image URL for image sitemap extension */
  imageUrl?: string;
}

export interface SitemapIndexItem {
  loc: string;
  lastmod: string;
}

/**
 * Build a translation map from blog collection entries.
 * Returns: originalSlug → Set<Locale> (always includes 'en' for English posts)
 */
export function buildBlogTranslationMap(
  posts: { id: string; data: { locale?: string; originalSlug?: string } }[]
): Map<string, Set<Locale>> {
  const map = new Map<string, Set<Locale>>();

  for (const post of posts) {
    const isTranslation = post.id.includes('/');

    if (!isTranslation) {
      // English post: id is the slug (e.g. "welcome")
      const slug = post.id;
      if (!map.has(slug)) {
        map.set(slug, new Set());
      }
      map.get(slug)!.add('en' as Locale);
    } else {
      // Translated post: use originalSlug or derive from id
      const slug = post.data.originalSlug || post.id.split('/').pop()!;
      const locale = (post.data.locale || post.id.split('/')[0]) as Locale;
      if (!map.has(slug)) {
        map.set(slug, new Set());
      }
      map.get(slug)!.add(locale);
      // Ensure English is always included
      map.get(slug)!.add('en' as Locale);
    }
  }

  return map;
}

/**
 * Expand English-only pages to indexable locale variants.
 * - Non-blog pages: expand to INDEXABLE_LOCALES (en, zh)
 * - Blog posts: expand only to locales present in blogTranslationMap and in INDEXABLE_LOCALES
 */
export function expandToAllLocales(
  pages: SitemapPage[],
  blogTranslationMap?: Map<string, Set<Locale>>
): SitemapEntry[] {
  const entries: SitemapEntry[] = [];

  for (const page of pages) {
    const pageAvailableLocales = page.availableLocales;

    if (page.isBlogPost && blogTranslationMap) {
      // Extract slug from /blog/{slug}
      const slug = page.url.replace(/^\/blog\//, '');
      const availableLocales = pageAvailableLocales || blogTranslationMap.get(slug) || new Set(['en' as Locale]);

      for (const locale of INDEXABLE_LOCALES) {
        if (!availableLocales.has(locale)) continue;
        entries.push({
          url: getLocalizedPath(page.url, locale),
          priority: page.priority,
          changefreq: page.changefreq,
          lastmod: page.lastmodByLocale?.[locale] ?? page.lastmod,
          englishPath: page.url,
          availableLocales,
          imageUrl: page.imageUrl,
        });
      }
    } else {
      const availableLocales = pageAvailableLocales || new Set(INDEXABLE_LOCALES);

      for (const locale of INDEXABLE_LOCALES) {
        if (!availableLocales.has(locale)) continue;
        entries.push({
          url: getLocalizedPath(page.url, locale),
          priority: page.priority,
          changefreq: page.changefreq,
          lastmod: page.lastmodByLocale?.[locale] ?? page.lastmod,
          englishPath: page.url,
          availableLocales: pageAvailableLocales,
          imageUrl: page.imageUrl,
        });
      }
    }
  }

  return entries;
}

/**
 * Generate xhtml:link hreflang elements for a given English path.
 * If availableLocales is provided, only those locales are included.
 * Only indexable locales are included in hreflang alternate links.
 * x-default always points to the English version.
 */
export function generateHreflangLinks(
  path: string,
  siteUrl: string,
  availableLocales?: Set<Locale>
): string {
  const targetLocales = availableLocales
    ? (INDEXABLE_LOCALES as readonly Locale[]).filter((l) => availableLocales.has(l))
    : [...INDEXABLE_LOCALES];

  const links = targetLocales.map((locale) => {
    const href = `${siteUrl}${getLocalizedPath(path, locale)}`;
    return `    <xhtml:link rel="alternate" hreflang="${locale}" href="${href}"/>`;
  });

  // x-default always points to English
  links.push(
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${siteUrl}${getLocalizedPath(path, DEFAULT_LOCALE)}"/>`
  );

  return links.join('\n');
}

/**
 * Render a standard <urlset> XML string from expanded SitemapEntry items.
 */
export function renderSitemapUrlsetXml(entries: SitemapEntry[], siteUrl: string): string {
  const hasImages = entries.some((entry) => Boolean(entry.imageUrl));
  const imageNs = hasImages ? '\n        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1"' : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"${imageNs}>
${entries
  .map(
    (entry) => `  <url>
    <loc>${siteUrl}${entry.url}</loc>${entry.lastmod ? `\n    <lastmod>${entry.lastmod}</lastmod>` : ''}
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
${generateHreflangLinks(entry.englishPath, siteUrl, entry.availableLocales)}${entry.imageUrl ? `\n    <image:image>\n      <image:loc>${siteUrl}${entry.imageUrl}</image:loc>\n    </image:image>` : ''}
  </url>`
  )
  .join('\n')}
</urlset>`;
}

/**
 * Render a standard <sitemapindex> XML string pointing to segmented child sitemaps.
 */
export function renderSitemapIndexXml(items: SitemapIndexItem[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${items
  .map(
    (item) => `  <sitemap>
    <loc>${item.loc}</loc>
    <lastmod>${item.lastmod}</lastmod>
  </sitemap>`
  )
  .join('\n')}
</sitemapindex>`;
}
