export const prerender = false;

import type { APIRoute } from 'astro';
import { api } from '../../lib/api';
import { fetchReviewQueueSnapshot, extractHostname } from '../../lib/queue';
import { siteKey } from '../../lib/submission-gates-core.mjs';
import { getDefaultEdgeCache } from '../../lib/edge-routing';

const QUEUE_CACHE_TTL_SECONDS = 300; // 5 minutes POP cache for default queue overview

export const GET: APIRoute = async ({ request, url, locals }) => {
  const d1 = locals.runtime?.env?.DB;
  const ctx = locals.runtime?.ctx;
  const limitParam = parseInt(url.searchParams.get('limit') || '15', 10);
  const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(50, limitParam)) : 15;
  const query = (url.searchParams.get('q') || url.searchParams.get('slug') || '').trim();

  // Serve unqueried overview from Cloudflare POP Cache API to protect D1 daily read budget.
  const cache = !query ? getDefaultEdgeCache() : null;
  const cacheKey = cache
    ? new Request(`${url.origin}/api/queue?limit=${limit}`, { method: 'GET' })
    : null;

  if (cache && cacheKey) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        const headers = new Headers(cached.headers);
        headers.set('X-Queue-Cache', 'HIT');
        return new Response(cached.body, {
          status: cached.status,
          statusText: cached.statusText,
          headers,
        });
      }
    } catch (err) {
      console.error('[api/queue] cache read error:', err);
    }
  }

  try {
    const snapshot = await fetchReviewQueueSnapshot(d1, {
      limit,
      lookupQuery: query || null,
    });

    let resolvedTool: { slug: string; name: string; status: string } | null = null;
    if (query && !snapshot.lookup && d1) {
      let cleanQ = query.toLowerCase();
      if (cleanQ.startsWith('http://') || cleanQ.startsWith('https://')) {
        cleanQ = extractHostname(cleanQ);
      }
      cleanQ = cleanQ.replace(/^www\./, '').replace(/\/+$/, '');
      const slugCandidate = cleanQ.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const keyCandidate = query.startsWith('http')
        ? siteKey(query) || cleanQ
        : siteKey(`https://${cleanQ}`) || cleanQ;

      // Split into two index-backed lookups (tools_slug_unique -> idx_tools_site_key).
      let found: { slug: string; name: string; status: string } | null = await d1
        .prepare(
          `SELECT slug, name, status FROM tools
           WHERE slug IN (?, ?)
           LIMIT 1`
        )
        .bind(cleanQ, slugCandidate)
        .first();

      if (!found && keyCandidate) {
        try {
          found = await d1
            .prepare(
              `SELECT slug, name, status FROM tools
               WHERE site_key = ?
               ORDER BY CASE status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, id ASC
               LIMIT 1`
            )
            .bind(keyCandidate)
            .first();
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!/no such column:\s*site_key/i.test(msg)) {
            throw err;
          }
        }
      }
      if (found) {
        resolvedTool = found;
      }
    }

    const payload = JSON.stringify({
      ok: true,
      data: {
        ...snapshot,
        resolvedTool,
      },
    });

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Cache-Control': query
        ? 'no-store'
        : `public, max-age=60, s-maxage=${QUEUE_CACHE_TTL_SECONDS}`,
      'X-Queue-Cache': query ? 'BYPASS' : 'MISS',
    };

    const response = new Response(payload, { status: 200, headers });

    if (cache && cacheKey && request.method === 'GET') {
      const storePromise = cache.put(cacheKey, response.clone()).catch((err) => {
        console.error('[api/queue] cache write error:', err);
      });
      if (ctx?.waitUntil) ctx.waitUntil(storePromise);
    }

    return response;
  } catch (err) {
    console.error('[api/queue] error:', err);
    return api.error('Failed to load review queue.', 500);
  }
};
