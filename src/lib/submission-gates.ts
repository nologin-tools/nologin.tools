import {
  checkHardGates,
  normalizeSubmissionUrl,
  normalizeSubmitterEmail,
  siteKey,
  siteKeyLikePatterns,
} from './submission-gates-core.mjs';

export {
  checkHardGates,
  normalizeSubmissionUrl,
  normalizeSubmitterEmail,
  siteKey,
  siteKeyLikePatterns,
};

export interface SiteDuplicate {
  id: number;
  slug: string;
  status: 'pending' | 'approved' | 'rejected';
}

/**
 * Find an existing tool that shares the same site identity ("one entry per site").
 * Pending and approved entries block a new submission. Rejected entries also block,
 * so the submitter is directed to the resubmit flow instead of creating URL slices.
 */
export async function findSiteDuplicate(
  d1: D1Database,
  url: string,
  excludeToolId?: number
): Promise<SiteDuplicate | null> {
  const key = siteKey(url);
  if (!key) return null;
  const exclude = typeof excludeToolId === 'number' ? ' AND id != ?' : '';

  // Fast path: O(log N) lookup via indexed tools.site_key (added in migration 0009).
  try {
    const fastParams: unknown[] = [key];
    if (typeof excludeToolId === 'number') fastParams.push(excludeToolId);
    const row = await d1
      .prepare(
        `SELECT id, slug, status FROM tools WHERE site_key = ?${exclude}
         ORDER BY CASE status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, id ASC
         LIMIT 1`
      )
      .bind(...fastParams)
      .first<SiteDuplicate>();
    return row ?? null;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!/no such column:\s*site_key/i.test(msg)) {
      throw err;
    }
  }

  // Fallback for unmigrated local fixtures before migration 0009.
  const patterns = siteKeyLikePatterns(key);
  const where = patterns.map(() => 'url LIKE ?').join(' OR ');
  const params: unknown[] = [...patterns];
  if (typeof excludeToolId === 'number') params.push(excludeToolId);

  const row = await d1
    .prepare(
      `SELECT id, slug, status FROM tools WHERE (${where})${exclude}
       ORDER BY CASE status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, id ASC
       LIMIT 1`
    )
    .bind(...params)
    .first<SiteDuplicate>();
  return row ?? null;
}

/**
 * Count recent submissions from the same canonical email address (including `+tag` aliases
 * such as `user+1@gmail.com` and `user+2@gmail.com`) using covering index `idx_tools_email_submitted`.
 */
export async function countRecentEmailSubmissions(
  d1: D1Database,
  rawEmail: string,
  windowStartSec: number,
  cap: number
): Promise<number> {
  const baseEmail = normalizeSubmitterEmail(rawEmail);
  const atIdx = baseEmail.indexOf('@');
  if (atIdx <= 0) return 0;

  const local = baseEmail.slice(0, atIdx);
  const plusStart = `${local}+`;
  // ASCII ',' (44) is immediately after '+' (43), giving an exact covering-index range for `local+*`.
  const plusEnd = `${local},`;
  const rangeLimit = Math.max(cap * 4, 20);

  const [exactRes, plusRes] = await d1.batch([
    d1
      .prepare(
        `SELECT submitter_email FROM tools
         WHERE submitter_email = ? AND submitted_at > ?
         LIMIT ?`
      )
      .bind(baseEmail, windowStartSec, cap),
    d1
      .prepare(
        `SELECT submitter_email FROM tools
         WHERE submitter_email >= ? AND submitter_email < ? AND submitted_at > ?
         LIMIT ?`
      )
      .bind(plusStart, plusEnd, windowStartSec, rangeLimit),
  ]);

  const exactCount = (exactRes?.results ?? []).length;
  const plusMatches = ((plusRes?.results ?? []) as { submitter_email: string }[]).filter(
    (row) => normalizeSubmitterEmail(row.submitter_email) === baseEmail
  ).length;

  return exactCount + plusMatches;
}
