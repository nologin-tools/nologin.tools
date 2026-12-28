import {
  DAILY_TOTAL_CAPACITY,
  DAILY_PRIORITY_CAPACITY,
  DAILY_STANDARD_MIN_CAPACITY,
  extractHostname,
  estimateWaitDays,
  formatEtaLabel,
  buildReviewQueue,
  toIsoString,
  extractCandidateGitHubRepo,
  extractSameOriginScriptUrls,
} from './queue-core.mjs';
import { checkHardGates, siteKey } from './submission-gates-core.mjs';

export {
  DAILY_TOTAL_CAPACITY,
  DAILY_PRIORITY_CAPACITY,
  DAILY_STANDARD_MIN_CAPACITY,
  extractHostname,
  estimateWaitDays,
  formatEtaLabel,
  buildReviewQueue,
  extractCandidateGitHubRepo,
  extractSameOriginScriptUrls,
};

export interface QueueItem {
  id: number;
  slug: string;
  name: string;
  hostname: string;
  submittedAt: string;
  hasExplicitBadge: boolean;
  badgeDisplayType: string;
  hasRepo: boolean;
  lane: 'priority' | 'standard';
  position: number;
  estimatedDays: number;
  etaLabel: { en: string; zh: string };
  fastTrackJump: {
    targetPosition: number;
    targetEstimatedDays: number;
    targetEtaLabel: { en: string; zh: string };
    daysSaved: number;
  } | null;
}

export interface ReviewQueueSnapshot {
  updatedAt: string;
  quota: {
    dailyTotal: number;
    dailyPriority: number;
    dailyStandardMin: number;
  };
  summary: {
    priorityCount: number;
    standardCount: number;
    totalPending: number;
    nextPriorityPosition: number;
    nextPriorityEtaDays: number;
    nextPriorityEtaLabel: { en: string; zh: string };
    standardTailEtaDays: number;
    standardTailEtaLabel: { en: string; zh: string };
  };
  priorityQueue: QueueItem[];
  standardQueue: QueueItem[];
  lookup: QueueItem | null;
}

interface RawPendingRow {
  id: number;
  slug: string;
  name: string;
  url: string;
  submitted_at: number | string;
  submitter_email: string | null;
  repo_url: string | null;
  display_type: string | null;
}

function toQueueItem(
  row: RawPendingRow,
  lane: 'priority' | 'standard',
  position: number,
  priorityCount: number,
  nextPriorityPosition: number,
  nextPriorityEtaDays: number,
  nextPriorityEtaLabel: { en: string; zh: string }
): QueueItem {
  const estimatedDays = estimateWaitDays(lane, position, priorityCount);
  return {
    id: Number(row.id),
    slug: String(row.slug),
    name: String(row.name || row.slug),
    hostname: extractHostname(row.url),
    submittedAt: toIsoString(row.submitted_at),
    hasExplicitBadge: row.display_type === 'explicit',
    badgeDisplayType: row.display_type || 'none',
    hasRepo: Boolean(row.repo_url),
    lane,
    position,
    estimatedDays,
    etaLabel: formatEtaLabel(estimatedDays, lane),
    fastTrackJump:
      lane === 'standard'
        ? {
            targetPosition: nextPriorityPosition,
            targetEstimatedDays: nextPriorityEtaDays,
            targetEtaLabel: nextPriorityEtaLabel,
            daysSaved: Math.max(1, estimatedDays - nextPriorityEtaDays),
          }
        : null,
  };
}

function passesHardGates(row: RawPendingRow): boolean {
  if (!row || !row.slug || !row.url) return false;
  return !checkHardGates({ url: row.url, submitterEmail: row.submitter_email || null });
}

/**
 * Fetch bounded two-lane review queue from D1 using indexed counts and LIMIT slices
 * (avoids full-table scans over thousands of pending submissions on every page load).
 *
 * Note: `totalPending` uses an indexed COUNT(*) on `status = 'pending'` directly
 * (relying on intake hard gates + batch-reject-pending cleanup instead of streaming
 * all pending rows into Worker memory to filter per request).
 */
export async function fetchReviewQueueSnapshot(
  d1: any,
  options: { limit?: number; lookupQuery?: string | null; skipHeads?: boolean } = {}
): Promise<ReviewQueueSnapshot> {
  if (!d1) {
    return buildReviewQueue([], options) as ReviewQueueSnapshot;
  }

  const limit = Math.max(1, Math.min(50, Number(options.limit) || 20));
  const rawQuery = (options.lookupQuery || '').trim().toLowerCase();
  const skipHeads = Boolean(options.skipHeads);
  const headFetchPriority = Math.min(limit + 10, 60);
  const headFetchStandard = Math.min(limit + 25, 75);

  const countStatements = [
    d1.prepare(
      `SELECT COUNT(*) AS cnt
       FROM badge_displays b
       INNER JOIN tools t ON t.id = b.tool_id
       WHERE b.display_type = 'explicit' AND t.status = 'pending'`
    ),
    d1.prepare(`SELECT COUNT(*) AS cnt FROM tools WHERE status = 'pending'`),
  ];

  const batchResults = skipHeads
    ? await d1.batch(countStatements)
    : await d1.batch([
        ...countStatements,
        d1
          .prepare(
            `SELECT t.id, t.slug, t.name, t.url, t.submitted_at, t.submitter_email, t.repo_url, b.display_type
             FROM badge_displays b
             INNER JOIN tools t ON t.id = b.tool_id
             WHERE b.display_type = 'explicit' AND t.status = 'pending'
             ORDER BY t.submitted_at ASC, t.id ASC
             LIMIT ?`
          )
          .bind(headFetchPriority),
        d1
          .prepare(
            `SELECT t.id, t.slug, t.name, t.url, t.submitted_at, t.submitter_email, t.repo_url, b.display_type
             FROM tools t
             LEFT JOIN badge_displays b ON b.tool_id = t.id
             WHERE t.status = 'pending' AND (b.display_type IS NULL OR b.display_type != 'explicit')
             ORDER BY t.submitted_at ASC, t.id ASC
             LIMIT ?`
          )
          .bind(headFetchStandard),
      ]);

  const [priorityCountRes, totalCountRes, priorityHeadRes, standardHeadRes] = batchResults;

  const priorityCount = Number(priorityCountRes?.results?.[0]?.cnt ?? 0);
  const totalPendingRaw = Number(totalCountRes?.results?.[0]?.cnt ?? 0);
  const standardCount = Math.max(0, totalPendingRaw - priorityCount);

  const nextPriorityPosition = priorityCount + 1;
  const nextPriorityEtaDays = estimateWaitDays('priority', nextPriorityPosition, priorityCount);
  const nextPriorityEtaLabel = formatEtaLabel(nextPriorityEtaDays, 'priority');

  const priorityRows = skipHeads
    ? []
    : ((priorityHeadRes?.results ?? []) as RawPendingRow[]).filter(passesHardGates).slice(0, limit);
  const standardRows = skipHeads
    ? []
    : ((standardHeadRes?.results ?? []) as RawPendingRow[]).filter(passesHardGates).slice(0, limit);

  const priorityQueue = priorityRows.map((row, idx) =>
    toQueueItem(
      row,
      'priority',
      idx + 1,
      priorityCount,
      nextPriorityPosition,
      nextPriorityEtaDays,
      nextPriorityEtaLabel
    )
  );
  const standardQueue = standardRows.map((row, idx) =>
    toQueueItem(
      row,
      'standard',
      idx + 1,
      priorityCount,
      nextPriorityPosition,
      nextPriorityEtaDays,
      nextPriorityEtaLabel
    )
  );

  // Lookup matching pending tool if requested
  let lookup: QueueItem | null = null;
  if (rawQuery) {
    let cleanQ = rawQuery;
    if (rawQuery.startsWith('http://') || rawQuery.startsWith('https://')) {
      cleanQ = extractHostname(rawQuery) || rawQuery;
    }
    cleanQ = cleanQ.replace(/^www\./, '').replace(/\/+$/, '');

    const headItems = [...priorityQueue, ...standardQueue];
    lookup =
      headItems.find((i) => i.slug.toLowerCase() === cleanQ) ||
      headItems.find((i) => i.hostname === cleanQ) ||
      headItems.find(
        (i) =>
          i.slug.toLowerCase().includes(cleanQ) ||
          i.hostname.includes(cleanQ) ||
          i.name.toLowerCase().includes(cleanQ)
      ) ||
      null;

    if (!lookup) {
      const slugCandidate = cleanQ.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const keyCandidate = rawQuery.startsWith('http')
        ? siteKey(rawQuery) || cleanQ
        : siteKey(`https://${cleanQ}`) || cleanQ;

      // Split into two separate index-backed probes so SQLite always seeks tools_slug_unique
      // or idx_tools_site_key instead of falling back to scanning idx_tools_status_submitted.
      let found: RawPendingRow | null = await d1
        .prepare(
          `SELECT t.id, t.slug, t.name, t.url, t.submitted_at, t.submitter_email, t.repo_url, b.display_type
           FROM tools t
           LEFT JOIN badge_displays b ON b.tool_id = t.id
           WHERE t.slug IN (?, ?) AND t.status = 'pending'
           LIMIT 1`
        )
        .bind(cleanQ, slugCandidate)
        .first();

      if (!found && keyCandidate) {
        try {
          found = await d1
            .prepare(
              `SELECT t.id, t.slug, t.name, t.url, t.submitted_at, t.submitter_email, t.repo_url, b.display_type
               FROM tools t
               LEFT JOIN badge_displays b ON b.tool_id = t.id
               WHERE t.site_key = ? AND t.status = 'pending'
               ORDER BY t.submitted_at ASC, t.id ASC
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

      if (found && passesHardGates(found)) {
        const isPriority = found.display_type === 'explicit';
        let position = 1;

        if (isPriority) {
          const priorityAheadRow = await d1
            .prepare(
              `SELECT COUNT(*) AS ahead
               FROM badge_displays b
               INNER JOIN tools t ON t.id = b.tool_id
               WHERE b.display_type = 'explicit'
                 AND t.status = 'pending'
                 AND (t.submitted_at, t.id) < (?, ?)`
            )
            .bind(found.submitted_at, found.id)
            .first();
          position = Number(priorityAheadRow?.ahead ?? 0) + 1;
        } else {
          // Covering-index COUNT(*) without LEFT JOIN badge_displays (halves D1 row reads),
          // subtracting only the small number of explicit-badge pending items ahead.
          const [totalAheadRes, priorityAheadRes] = await d1.batch([
            d1
              .prepare(
                `SELECT COUNT(*) AS ahead
                 FROM tools
                 WHERE status = 'pending'
                   AND (submitted_at, id) < (?, ?)`
              )
              .bind(found.submitted_at, found.id),
            d1
              .prepare(
                `SELECT COUNT(*) AS ahead
                 FROM badge_displays b
                 INNER JOIN tools t ON t.id = b.tool_id
                 WHERE b.display_type = 'explicit'
                   AND t.status = 'pending'
                   AND (t.submitted_at, t.id) < (?, ?)`
              )
              .bind(found.submitted_at, found.id),
          ]);
          const totalAhead = Number(totalAheadRes?.results?.[0]?.ahead ?? 0);
          const priorityAhead = Number(priorityAheadRes?.results?.[0]?.ahead ?? 0);
          position = Math.max(0, totalAhead - priorityAhead) + 1;
        }

        lookup = toQueueItem(
          found,
          isPriority ? 'priority' : 'standard',
          position,
          priorityCount,
          nextPriorityPosition,
          nextPriorityEtaDays,
          nextPriorityEtaLabel
        );
      }
    }
  }

  const standardTailDays =
    standardCount > 0
      ? estimateWaitDays('standard', standardCount, priorityCount)
      : estimateWaitDays('standard', 1, priorityCount);

  return {
    updatedAt: new Date().toISOString(),
    quota: {
      dailyTotal: DAILY_TOTAL_CAPACITY,
      dailyPriority: DAILY_PRIORITY_CAPACITY,
      dailyStandardMin: DAILY_STANDARD_MIN_CAPACITY,
    },
    summary: {
      priorityCount,
      standardCount,
      totalPending: priorityCount + standardCount,
      nextPriorityPosition,
      nextPriorityEtaDays,
      nextPriorityEtaLabel,
      standardTailEtaDays: standardTailDays,
      standardTailEtaLabel: formatEtaLabel(standardTailDays, 'standard'),
    },
    priorityQueue,
    standardQueue,
    lookup,
  };
}
