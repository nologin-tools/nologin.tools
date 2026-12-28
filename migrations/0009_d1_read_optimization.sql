-- D1 read-volume & query-plan optimization (fixes Error 7500 daily row read exhaustion).
-- 1. Persist canonical site_key on tools so duplicate checks use an O(log N) index instead of URL LIKE scans.
ALTER TABLE tools ADD COLUMN site_key text;

WITH parsed AS (
  SELECT
    id,
    lower(
      CASE
        WHEN instr(trim(url), '://') > 0 THEN substr(trim(url), instr(trim(url), '://') + 3)
        ELSE trim(url)
      END
    ) AS after_scheme
  FROM tools
  WHERE site_key IS NULL AND url IS NOT NULL AND trim(url) != ''
),
no_qh AS (
  SELECT
    id,
    CASE
      WHEN instr(after_scheme, '?') > 0 AND instr(after_scheme, '#') > 0
        THEN substr(after_scheme, 1, min(instr(after_scheme, '?'), instr(after_scheme, '#')) - 1)
      WHEN instr(after_scheme, '?') > 0
        THEN substr(after_scheme, 1, instr(after_scheme, '?') - 1)
      WHEN instr(after_scheme, '#') > 0
        THEN substr(after_scheme, 1, instr(after_scheme, '#') - 1)
      ELSE after_scheme
    END AS host_path
  FROM parsed
),
split AS (
  SELECT
    id,
    CASE WHEN instr(host_path, '/') > 0 THEN substr(host_path, 1, instr(host_path, '/') - 1) ELSE host_path END AS raw_host,
    CASE WHEN instr(host_path, '/') > 0 THEN ltrim(substr(host_path, instr(host_path, '/') + 1), '/') ELSE '' END AS rest_path
  FROM no_qh
),
cleaned AS (
  SELECT
    id,
    CASE
      WHEN substr(CASE WHEN instr(raw_host, ':') > 0 THEN substr(raw_host, 1, instr(raw_host, ':') - 1) ELSE raw_host END, 1, 4) = 'www.'
        THEN substr(CASE WHEN instr(raw_host, ':') > 0 THEN substr(raw_host, 1, instr(raw_host, ':') - 1) ELSE raw_host END, 5)
      ELSE CASE WHEN instr(raw_host, ':') > 0 THEN substr(raw_host, 1, instr(raw_host, ':') - 1) ELSE raw_host END
    END AS host,
    CASE WHEN instr(rest_path, '/') > 0 THEN substr(rest_path, 1, instr(rest_path, '/') - 1) ELSE rest_path END AS first_seg
  FROM split
)
UPDATE tools
SET site_key = CASE
  WHEN (
    cleaned.host = 'github.io' OR cleaned.host LIKE '%.github.io'
    OR cleaned.host = 'gitlab.io' OR cleaned.host LIKE '%.gitlab.io'
    OR cleaned.host = 'codeberg.page' OR cleaned.host LIKE '%.codeberg.page'
    OR cleaned.host = 'sourceforge.io' OR cleaned.host LIKE '%.sourceforge.io'
    OR cleaned.host = 'brewpage.app' OR cleaned.host LIKE '%.brewpage.app'
  ) AND cleaned.first_seg != ''
    THEN cleaned.host || '/' || cleaned.first_seg
  ELSE cleaned.host
END
FROM cleaned
WHERE tools.id = cleaned.id;

-- 2. Covering/lookup indexes for high-frequency hot paths (submit, queue, health checks, SSR related tools).
CREATE INDEX IF NOT EXISTS idx_tools_site_key ON tools (site_key, status, submitted_at, id);
CREATE INDEX IF NOT EXISTS idx_tools_ip_submitted ON tools (submitter_ip_hash, submitted_at);
CREATE INDEX IF NOT EXISTS idx_tools_email_submitted ON tools (submitter_email, submitted_at);
CREATE INDEX IF NOT EXISTS idx_tools_status_submitted ON tools (status, submitted_at, id);
CREATE INDEX IF NOT EXISTS idx_health_checks_checked_at ON health_checks (checked_at);
CREATE INDEX IF NOT EXISTS idx_tags_key_value_tool ON tags (tag_key, tag_value, tool_id);
CREATE INDEX IF NOT EXISTS idx_badge_displays_type_tool ON badge_displays (display_type, tool_id);
