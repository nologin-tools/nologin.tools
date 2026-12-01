import type { APIRoute } from 'astro';
import { SITEMAP_PARTS, renderSitemapIndexXml } from '../lib/sitemap';
import { loadSitemapSegments } from './sitemap-[part].xml';

export const GET: APIRoute = async () => {
  const siteUrl = import.meta.env.SITE?.replace(/\/$/, '') || 'https://nologin.tools';
  const segments = await loadSitemapSegments();

  const indexItems = SITEMAP_PARTS.map((part) => {
    const lastmod = segments[part].reduce((latest, entry) => {
      return entry.lastmod && entry.lastmod > latest ? entry.lastmod : latest;
    }, '2026-01-01');

    return {
      loc: `${siteUrl}/sitemap-${part}.xml`,
      lastmod,
    };
  });

  const xml = renderSitemapIndexXml(indexItems);

  return new Response(xml, {
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
    },
  });
};
