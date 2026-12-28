import type { APIRoute, GetStaticPaths } from 'astro';
import { getCollection } from 'astro:content';
import { getApprovedTools, getAvailableToolLocales, getToolContentDate, getToolEditorial } from '../data/loader';
import { isSitemapTier1Tool } from '../lib/sitemap-tier.mjs';
import { latestContentDate } from '../lib/content-dates.mjs';
import { INDEXABLE_LOCALES } from '../i18n/config';
import { TAG_DEFINITIONS, categoryToSlug, TAG_PAGES_ALLOWLIST, tagValueToSlug } from '../lib/tags';
import {
  SITEMAP_PARTS,
  buildBlogTranslationMap,
  expandToAllLocales,
  renderSitemapUrlsetXml,
  type SitemapEntry,
  type SitemapPage,
  type SitemapPart,
} from '../lib/sitemap';
import { getAlternativeTargets, getToolsForAlternative } from '../lib/alternatives';
import { getComparisonPairs } from '../lib/comparisons';
import { getWorkflowRecipes } from '../lib/workflows';
import { CURATED_COLLECTIONS } from '../lib/collections';

const EXISTING_BLOG_HERO_IMAGES = new Set(
  Object.keys(import.meta.glob('/public/blog/images/*/hero.jpg')).map((p) => p.replace(/^\/public/, ''))
);

function resolveBlogHeroImageUrl(slug: string, hasHeroImageQuery: boolean): string | undefined {
  if (!hasHeroImageQuery) return undefined;
  const relPath = `/blog/images/${slug}/hero.jpg`;
  return EXISTING_BLOG_HERO_IMAGES.has(relPath) ? relPath : undefined;
}

export async function loadSitemapSegments(): Promise<Record<SitemapPart, SitemapEntry[]>> {
  const approvedTools = getApprovedTools();

  function getLatestToolDates(predicate: (t: (typeof approvedTools)[number]) => boolean) {
    return Object.fromEntries(
      INDEXABLE_LOCALES.map((locale) => [
        locale,
        latestContentDate(approvedTools.filter(predicate).map((tool) => getToolContentDate(tool, locale))),
      ])
    );
  }
  const catalogDates = getLatestToolDates(() => true);

  const staticPages: SitemapPage[] = [
    { url: '/', priority: '1.0', changefreq: 'daily', lastmodByLocale: catalogDates },
    { url: '/finder', priority: '0.8', changefreq: 'daily', lastmodByLocale: catalogDates },
    { url: '/lab', priority: '0.8', changefreq: 'daily', lastmodByLocale: catalogDates },
    { url: '/extension', priority: '0.8', changefreq: 'weekly', lastmod: '2026-09-17' },
    { url: '/developers', priority: '0.7', changefreq: 'weekly', lastmod: '2026-09-17' },
    { url: '/about', priority: '0.5', changefreq: 'monthly', lastmod: '2026-03-20' },
    { url: '/privacy', priority: '0.5', changefreq: 'monthly', lastmod: '2026-09-17' },
    { url: '/badge', priority: '0.6', changefreq: 'monthly', lastmod: '2026-03-20' },
    { url: '/submit', priority: '0.7', changefreq: 'monthly', lastmod: '2026-03-20' },
  ];

  const categoryDef = TAG_DEFINITIONS.find((d) => d.key === 'category');
  const categoryPages: SitemapPage[] = (categoryDef?.values ?? []).map((cat) => ({
    url: `/category/${categoryToSlug(cat)}`,
    priority: '0.7',
    changefreq: 'weekly',
    lastmodByLocale: getLatestToolDates((t) => t.tags.some((tag) => tag.tagKey === 'category' && tag.tagValue === cat)),
  }));

  const tagPages: SitemapPage[] = TAG_PAGES_ALLOWLIST.map((item) => ({
    url: `/tag/${tagValueToSlug(item.value)}`,
    priority: '0.6',
    changefreq: 'weekly',
    lastmodByLocale: getLatestToolDates((t) =>
      t.tags.some((tag) => tag.tagKey === item.key && tag.tagValue === item.value)
    ),
  }));

  const alternativePages: SitemapPage[] = getAlternativeTargets().map((alt) => {
    const altSlugs = new Set(getToolsForAlternative(alt).map((t) => t.slug));
    return {
      url: `/alternative/${alt.slug}`,
      priority: '0.8',
      changefreq: 'weekly',
      lastmodByLocale: getLatestToolDates((t) => altSlugs.has(t.slug)),
    };
  });

  const comparisonPages: SitemapPage[] = getComparisonPairs().map((pair) => ({
    url: `/compare/${pair.slug}`,
    priority: '0.8',
    changefreq: 'weekly',
    lastmodByLocale: getLatestToolDates((t) => t.slug === pair.toolASlug || t.slug === pair.toolBSlug),
  }));

  const workflowPages: SitemapPage[] = getWorkflowRecipes().map((workflow) => {
    const stepSlugs = new Set(workflow.steps.map((s) => s.toolSlug));
    return {
      url: `/workflow/${workflow.slug}`,
      priority: '0.8',
      changefreq: 'weekly',
      lastmodByLocale: getLatestToolDates((t) => stepSlugs.has(t.slug)),
    };
  });

  const collectionPages: SitemapPage[] = CURATED_COLLECTIONS.map((col) => {
    const itemSlugs = new Set(col.items.map((item) => item.toolSlug));
    return {
      url: `/collection/${col.slug}`,
      priority: '0.8',
      changefreq: 'weekly',
      lastmodByLocale: getLatestToolDates((t) => itemSlugs.has(t.slug)),
    };
  });

  const hubPages: SitemapPage[] = [
    ...staticPages,
    ...categoryPages,
    ...tagPages,
    ...alternativePages,
    ...comparisonPages,
    ...workflowPages,
    ...collectionPages,
  ];
  const hubEntries = expandToAllLocales(hubPages);

  // Tool pages (Tier-1 Holdback): emit high-signal tools (CADES >= 80, Featured, or Explicit Badge,
  // never emergency-only <70) so Googlebot prioritizes authoritative listings over thin long-tail entries.
  // Intentionally omit synthetic /api/og/{slug} <image:image> entries to conserve crawl budget.
  const tier1Tools = approvedTools.filter((t) =>
    isSitemapTier1Tool(t, getToolEditorial(t.slug, 'en'))
  );
  const toolPages: SitemapPage[] = tier1Tools.map((t) => ({
    url: `/tool/${t.slug}`,
    priority: '0.8',
    changefreq: 'weekly',
    lastmodByLocale: Object.fromEntries(INDEXABLE_LOCALES.map((locale) => [locale, getToolContentDate(t, locale)])),
    availableLocales: getAvailableToolLocales(t),
  }));
  const allToolEntries = expandToAllLocales(toolPages);
  const toolsEnEntries = allToolEntries.filter((entry) => !entry.url.startsWith('/zh/'));
  const toolsZhEntries = allToolEntries.filter((entry) => entry.url.startsWith('/zh/'));

  // Blog pages
  const blogPosts = await getCollection('blog');
  const englishPosts = blogPosts.filter((p) => !p.id.includes('/'));
  const blogTranslationMap = buildBlogTranslationMap(blogPosts);

  const latestBlogLastmod = englishPosts.reduce((latest, p) => {
    const d = (p.data.updatedAt || p.data.publishedAt).toISOString().split('T')[0];
    return d > latest ? d : latest;
  }, '2026-01-01');

  const blogListPage: SitemapPage[] = [
    { url: '/blog', priority: '0.8', changefreq: 'daily', lastmod: latestBlogLastmod },
  ];

  const blogPostPages: SitemapPage[] = englishPosts.map((post) => ({
    url: `/blog/${post.id}`,
    priority: '0.7',
    changefreq: 'weekly',
    lastmod: (post.data.updatedAt || post.data.publishedAt).toISOString().split('T')[0],
    isBlogPost: true,
    imageUrl: resolveBlogHeroImageUrl(post.id, Boolean(post.data.heroImageQuery)),
  }));

  const blogTagLastmodMap = new Map<string, string>();
  for (const post of englishPosts) {
    const postDate = (post.data.updatedAt || post.data.publishedAt).toISOString().split('T')[0];
    for (const rawTag of post.data.tags) {
      const tag = rawTag.toLowerCase();
      const prev = blogTagLastmodMap.get(tag) || '';
      if (postDate > prev) blogTagLastmodMap.set(tag, postDate);
    }
  }
  const blogTagPages: SitemapPage[] = [...blogTagLastmodMap.entries()].map(([tag, lastmod]) => ({
    url: `/blog/tag/${tag}`,
    priority: '0.5',
    changefreq: 'weekly',
    lastmod,
  }));

  const blogEntries = [
    ...expandToAllLocales(blogListPage),
    ...expandToAllLocales(blogPostPages, blogTranslationMap),
    ...expandToAllLocales(blogTagPages),
  ];

  return {
    hubs: hubEntries,
    blog: blogEntries,
    'tools-en': toolsEnEntries,
    'tools-zh': toolsZhEntries,
  };
}

export const getStaticPaths: GetStaticPaths = () => {
  return SITEMAP_PARTS.map((part) => ({
    params: { part },
  }));
};

export const GET: APIRoute = async ({ params }) => {
  const siteUrl = import.meta.env.SITE?.replace(/\/$/, '') || 'https://nologin.tools';
  const part = params.part as SitemapPart;
  const segments = await loadSitemapSegments();
  const entries = segments[part];

  if (!entries) {
    return new Response('Not Found', { status: 404 });
  }

  const xml = renderSitemapUrlsetXml(entries, siteUrl);

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
