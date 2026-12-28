export const prerender = false;

import type { APIRoute } from 'astro';
import { getApprovedTools } from '../../../data/loader';

/**
 * Legacy public tool listing endpoint — backed by static build-data.json (0 D1 reads)
 * to protect D1 free-tier read quotas from external scrapers.
 */
export const GET: APIRoute = async ({ url }) => {
  const query = (url.searchParams.get('q') || '').trim().toLowerCase();
  const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
  const perPage = 24;

  let results = getApprovedTools();

  if (query) {
    results = results.filter(
      (t) =>
        t.name.toLowerCase().includes(query) ||
        (t.description && t.description.toLowerCase().includes(query))
    );
  }

  const total = results.length;
  const paged = results.slice((page - 1) * perPage, page * perPage);

  return new Response(
    JSON.stringify({
      ok: true,
      data: {
        tools: paged.map((t) => ({
          id: t.id,
          slug: t.slug,
          name: t.name,
          url: t.url,
          description: t.description,
          coreTask: t.coreTask,
          status: t.status,
          approvedAt: t.approvedAt,
          tags: (t.tags || []).map((tag) => ({ key: tag.tagKey, value: tag.tagValue })),
        })),
        pagination: {
          page,
          perPage,
          total,
          totalPages: Math.ceil(total / perPage),
        },
      },
    }),
    {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=300, s-maxage=3600',
      },
    }
  );
};
