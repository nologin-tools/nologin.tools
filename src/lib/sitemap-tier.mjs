// @ts-check

/**
 * Sitemap & indexability quality gate (Tier-1 Holdback).
 *
 * Keeps Googlebot focused on high-value tool pages while preventing low-scoring
 * or emergency-only outliers from diluting site-wide quality signals.
 */

export const SITEMAP_TIER1_MIN_SCORE = 80;
export const EMERGENCY_ONLY_MAX_SCORE = 69;

/**
 * Whether a tool is classified as emergency-only (<70 CADES score).
 * @param {any} editorial
 * @returns {boolean}
 */
export function isEmergencyOnlyTool(editorial) {
  if (!editorial || typeof editorial !== 'object') return false;
  if (editorial.verdictTier === 'emergency-only') return true;
  const overall = editorial.productScore?.overall;
  return typeof overall === 'number' && overall <= EMERGENCY_ONLY_MAX_SCORE;
}

/**
 * Tier-1 Sitemap eligibility:
 * - Never includes emergency-only (<70) tools.
 * - Includes tools with CADES overall >= 80, Featured tools, or tools displaying an explicit verified badge.
 * @param {{ isFeatured?: boolean, badgeDisplayType?: string | null }} tool
 * @param {any} editorial
 * @returns {boolean}
 */
export function isSitemapTier1Tool(tool, editorial) {
  if (isEmergencyOnlyTool(editorial)) return false;
  const overall = editorial?.productScore?.overall;
  if (typeof overall === 'number' && overall >= SITEMAP_TIER1_MIN_SCORE) return true;
  if (tool?.isFeatured) return true;
  if (tool?.badgeDisplayType === 'explicit') return true;
  return false;
}
