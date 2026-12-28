import slugsJson from './approved-slugs.json';

const approvedSlugSet = new Set<string>(
  Array.isArray(slugsJson) ? (slugsJson as string[]) : []
);

/**
 * Lightweight O(1) check used by Cloudflare Worker entrypoint & middleware
 * without pulling multi-megabyte build-data.json or tool-editorial.json into every edge request.
 */
export function isApprovedStaticSlug(slug: string): boolean {
  return approvedSlugSet.has(slug);
}
