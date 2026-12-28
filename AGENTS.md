# nologin.tools

A curated directory of privacy-friendly tools that work without login.

## Organization Identity

Dual-brand strategy: **nologin.tools** is the product/website brand, **NoLoginTools.org** is the organization identity (like Let's Encrypt by ISRG).
- **nologin.tools** appears in: Header brand text, page titles, SEO, product references
- **NoLoginTools.org** appears in: Footer attribution, About page, badge certificate issuer, badge/embed `title` attributes, SVG `aria-label`/`<title>`
- Badge embed `<img>` tags use `title="Verified by NoLoginTools.org"`
- All SVG badges use `aria-label="Verified by NoLoginTools.org"` and `<title>Verified by NoLoginTools.org</title>`

## Tech Stack

- **Framework**: Astro (Static + ISR hybrid mode)
- **Hosting**: Cloudflare Pages (static pages free, SSR via Pages Functions)
- **Database**: Cloudflare D1 (SQLite) via Drizzle ORM
- **Styling**: Tailwind CSS v4 + `@tailwindcss/typography` (prose styles for blog)
- **Package Manager**: pnpm
- **Cron & Automation**: Antigravity modular agentic skills (`.agents/skills/`): patrol orchestrator (`.agents/skills/autonomous-patrol/`: hard gates, triage, health anomaly review, rolling regression scan, ecosystem, SEO), **daily deep-evaluation quota** (`.agents/skills/daily-evaluation/`: ≥10 pending evaluations + 3 re-evaluations of approved tools per day (anomalies first, then stalest), separate session), vetting & ingestion (`.agents/skills/submission-review/`), CADES 2.0 evaluation (`.agents/skills/tool-evaluation/`), health & ecosystem (`.agents/skills/health-patrol/`), technical SEO (`.agents/skills/daily-seo-audit/`) + GitHub Actions: daily export (`data-export.yml`), full-catalog health checks twice daily (`health-check.yml`)
- **Operations state**: `src/data/regression-ledger.json` (committed: per-tool scan rotation (70 tools/day, ~10-day cycle) + open regression anomalies + lastDeepEvalAt); `reports/` (gitignored, local: triage reports, `evaluation-queue.json`, `evaluations/<date>.jsonl` quota evidence, regression reports)
- **Build Data**: D1 REST API → `src/data/build-data.json` (approved tools only, no `submitterEmail` PII) + `src/data/approved-slugs.json` (~15 KB lightweight index for Worker edge routing) → static HTML (twice-daily scheduled rebuild at UTC 04:00 & 16:00)

## Project Structure

```
scripts/
├── fetch-build-data.mjs          # D1 REST API → build-data.json (run at build time, supports --mock)
├── add-blog-hero-image.mjs       # Hero image downloader with 3-level fallback (Unsplash API → Unsplash Source → Picsum)
├── batch-reject-pending.mjs      # Hard-gate rejection of pending tools via review API (shared gates + legacy heuristics)
├── triage-pending.mjs            # HTTP/static-HTML triage → Tier A/B evaluation queue, Tier C confirm-then-reject
├── run-health-checks.mjs         # Full-catalog liveness checks (GitHub Actions health-check.yml)
├── lib/                          # env.mjs (.env.local loader), d1.mjs (D1 REST/wrangler client), admin-api.mjs (canonical write path)
├── lab/                          # CADES harness + regression-ledger.mjs, regression-signals.mjs, triage-core.mjs, evaluation-queue.mjs
├── daily-seo-audit.mjs           # Technical SEO audit & IndexNow pipeline
├── prune-blogs-and-generate-redirects.mjs # Blog post pruning and redirect generation
├── push-indexnow.mjs             # Push URLs to IndexNow
├── syndicate-blog.mjs            # Blog syndication to Dev.to, Mastodon, Bluesky
├── tag-definitions.json          # Shared TAG_DEFINITIONS for scripts (single source, mirrors src/lib/tags.ts)
├── validate-blog-post.mjs        # Markdown blog post validation
└── __tests__/
    ├── add-blog-hero-image.test.mjs     # Hero image script tests (18 cases)
    ├── category-pages.test.mjs          # Category slug utility tests (9 cases)
    ├── daily-seo-audit.test.mjs         # Daily SEO audit tests
    ├── geo-llms.test.mjs                # GEO llms.txt tests (6 cases)
    ├── headers.test.mjs                 # Cache-Control headers validation tests (8 cases)
    ├── i18n-json-validity.test.mjs      # i18n JSON syntax validity tests
    ├── i18n-utils.test.mjs              # i18n utility function tests (29 cases)
    ├── rss.test.mjs                     # RSS feed generation tests (10 cases)
    ├── seo-geo-schema.test.mjs          # Schema JSON-LD validation tests
    ├── seo-recovery-redirects.test.mjs  # 404 recovery redirects tests
    ├── seo-robots.test.mjs              # robots.txt AI bot directives tests (5 cases)
    ├── regression-ledger.test.mjs       # Regression rotation, hard signals, health-core semantics
    ├── sitemap.test.mjs                 # Sitemap multi-locale generation tests (23 cases)
    ├── submission-gates.test.mjs        # Intake hard gates, URL normalization, site identity
    ├── triage.test.mjs                  # Pending triage tiers + evaluation queue ordering
    ├── syndicate-blog.test.mjs          # Blog syndication tests (29 cases)
    ├── tool-seo.test.mjs                # Tool SEO metadata fallback tests
    └── validate-blog-post.test.mjs      # Blog post validation tests (20 cases)
src/
├── i18n/
│   ├── config.ts         # Locale constants, types, labels, OG locale map
│   ├── utils.ts          # t(), loadTranslations(), getLocaleFromUrl(), getLocalizedPath(), getPathWithoutLocale()
│   ├── en.json           # English UI strings (~200 keys, source of truth)
│   └── {zh,ja,ko,es,fr,de,pt}.json  # Translated UI strings (English en.json is source of truth)
├── data/
│   ├── build-data.json   # Build-time snapshot from D1 (gitignored, generated by scripts/)
│   ├── loader.ts         # Type-safe data layer: getApprovedTools(), computeScore(), getLocalizedDescription(), etc.
│   └── translations/{locale}.json  # Tool description translations (synced via scripts/sync-tool-translations.mjs)
├── db/schema.ts          # Drizzle tables: tools, tags, health_checks, badge_displays, edit_suggestions, data_exports
├── db/index.ts           # getDb(d1) helper (used only by SSR pages/API)
├── content.config.ts     # Astro Content Collections config (blog); supports locale, originalSlug, sourceHash, heroImageQuery
├── content/blog/         # Blog posts in Markdown (frontmatter: title, description, publishedAt, updatedAt, author, tags, featured)
│   └── {zh,ja,...}/      # Translated blog posts (curated)
├── lib/                  # Utilities: api, archive, badge, github, health, sitemap, tags, utils
├── layouts/Layout.astro  # Base layout with SEO meta, hreflang tags, locale-aware; `bare` hides Header/Footer, `hideHeader` hides Header only
├── components/
│   ├── HomePage.astro        # Homepage renderer (extracted from index.astro, accepts locale prop)
│   ├── AboutPage.astro       # About page renderer (extracted from about.astro)
│   ├── SubmitPage.astro      # Submit form renderer (extracted from submit.astro)
│   ├── SubmitSuccessPage.astro # Submit success page renderer (extracted from submit/success.astro)
│   ├── NotFoundPage.astro    # 404 page renderer (extracted from 404.astro)
│   ├── BadgeInfoPage.astro   # Badge info page renderer (extracted from badge/index.astro)
│   ├── BlogListPage.astro    # Blog list renderer (extracted from blog/index.astro)
│   ├── ToolDetailPage.astro  # Shared tool detail renderer (used by static + SSR)
│   ├── BadgeDetailPage.astro # Shared badge detail renderer (used by static + SSR)
│   ├── CategoryPage.astro     # Category landing page renderer (accepts locale + category props)
│   ├── LanguageSwitcher.astro # Language selector with cookie-based preference
│   └── ...               # Header, Footer, ToolCard, HealthBadge, TagPicker
├── pages/
│   ├── index.astro       # English homepage → <HomePage locale="en" />
│   ├── submit.astro      # English submit → <SubmitPage locale="en" />
│   ├── about.astro       # English about → <AboutPage locale="en" />
│   ├── 404.astro         # English 404 → <NotFoundPage locale="en" />
│   ├── submit/success.astro  # SSR (reads URL params) → <SubmitSuccessPage />
│   ├── tool/[slug].astro     # English static with getStaticPaths
│   ├── badge/index.astro     # English badge info → <BadgeInfoPage locale="en" />
│   ├── badge/[slug].astro    # English badge detail static
│   ├── blog/index.astro      # English blog list → <BlogListPage locale="en" />
│   ├── blog/[slug].astro     # English blog post static
│   ├── category/[slug].astro # English category landing page static
│   ├── [lang]/               # ★ Multi-language dynamic routes
│   │   ├── index.astro       # getStaticPaths() for zh
│   │   ├── about.astro
│   │   ├── submit.astro
│   │   ├── submit/success.astro # SSR (reads URL params) → <SubmitSuccessPage locale={lang} />
│   │   ├── 404.astro
│   │   ├── tool/[slug].astro # getStaticPaths() → lang × slug
│   │   ├── badge/index.astro
│   │   ├── badge/[slug].astro
│   │   ├── blog/index.astro
│   │   ├── blog/[slug].astro
│   │   └── category/[slug].astro # getStaticPaths() → lang × category
│   ├── ssr/tool/[slug].astro    # English ISR fallback
│   ├── ssr/badge/[slug].astro   # English ISR fallback
│   ├── ssr/[lang]/tool/[slug].astro   # ★ Multi-language ISR fallback
│   ├── ssr/[lang]/badge/[slug].astro  # ★ Multi-language ISR fallback
│   ├── admin/index.astro     # Full admin dashboard (SSR, secret-protected)
│   ├── sitemap.xml.ts        # Static (with xhtml:link for all locales, image:image extension)
│   ├── rss.xml.ts            # Static RSS 2.0 feed (English blog posts)
│   └── api/              # submit, review, edit, resubmit, tools/[slug], admin/*, og/[slug]
├── middleware.ts          # ISR rewrite logic + Cache API + Accept-Language redirect
sites/org/                # NologinTools.org — organization authority site (independent Astro project)
```

## Page Rendering Strategy

| Page | Mode | Data Source |
|------|------|-------------|
| `/` (homepage) | Static | `loader.ts` (build data), no Header, no client-side JS |
| `/tool/[slug]` | Static + ISR | Known: `getStaticPaths()` / New: SSR fallback `/ssr/tool/[slug]` |
| `/badge/[slug]` | Static + ISR | Known: `getStaticPaths()` / New: SSR fallback `/ssr/badge/[slug]` |
| `/sitemap.xml` | Static | `loader.ts` (build data) |
| `/rss.xml` | Static | Content Collection (`getCollection('blog')`) |
| `/blog` | Static | Content Collection (`getCollection('blog')`) |
| `/blog/[slug]` | Static | Content Collection + `render()` |
| `/{lang}/` (all pages) | Static | Same as English + locale prop |
| `/{lang}/tool/[slug]` | Static + ISR | Same as English + locale prop |
| `/category/[slug]` | Static | `loader.ts` + `tags.ts` (11 categories × 2 locales) |
| `/about`, `/submit`, `/badge`, `/404` | Static | No data needed |
| `/submit/success` | SSR | URL params |
| `/admin` | SSR | D1 (batch queries) |
| `/api/*` (13 endpoints) | SSR | D1 |

## Key Conventions

- **Slug**: Generated from tool URL — `urlToSlug("https://excalidraw.com")` → `"excalidraw-com"`
- **Tags**: Key:Value format — `category:Design`, `source:Open Source`, `pricing:Free`
  - 7 tag dimensions: `category` (single-select, first in TAG_DEFINITIONS, 11 values), `data`, `privacy`, `type`, `hosting`, `offline`, `pricing`
  - `source` tag is auto-derived: if `repo_url` is set, `source:Open Source` is automatically added during submit/resubmit/tool-update (not in TAG_DEFINITIONS, but still stored in tags table for backward compatibility)
  - `category` tags use blue chip styling (`.chip-category`), displayed value-only (no `category:` prefix)
- **Homepage**: Minimalist list-style single page (Hacker News-inspired), **no Header** (`hideHeader` prop on Layout). All tools displayed on one page, no search, no pagination, no cards. Grouped by category per `TAG_DEFINITIONS` order, each group sorted by recommendation score descending. Tools without a category go to "Other" group at the end.
  - **Hero**: Simple title (`nologin.tools`), tagline, then a combined stats+nav line (`X verified tools · Submit · Badge · About`). No bookmark hint, no client-side JS.
  - **Category navigation**: Inline anchor links (`AI · Design · Writing · ...`) at top, scroll to `#cat-{name}` sections.
  - **Tool list item** (`.tool-item`): Single line per tool — 16px favicon + ★ (featured only, gold) + bold name (link to `/tool/[slug]`) + `—` hostname (external link) + optional `⚡ {score}` Product Score badge (if audited in NoLogin Lab) + `—` description + right-aligned health status (`✓ Online` / `⚠ Unstable` / `✗ Offline`). Mobile: name+hostname on first line, description wraps to second line.
  - **Category heading** (`.category-heading`): Bold title + count in parentheses, `border-b-2` separator.
  - No client-side JS on homepage.
- **NoLogin Lab Product Power Score & Empirical Vetting (CADES 2.0 Route A)**:
  - Agent-led conversational dogfooding framework (`docs/CADES-2.0-ROUTE-A-SPEC.md`, executable via skill `.agents/skills/tool-evaluation/`) powered by `scripts/lab/dogfood-session.mjs`, `cades-cognitive.mjs`, and native `ego-browser`.
  - The Agent personally operates Chromium across multiple turns (`start` → `act` → `export` → `finish`), visually inspects screenshots (`view_file`), injects grounded fixtures (`scripts/lab/fixtures/`), audits zero-egress network payloads, and tests downloaded artifacts with `output-inspector.mjs` (Magic Bytes, anti-bait-trap, watermark signatures).
  - Anti-inflation 5D score calibration (0-100): Frictionless UX (20), Functional Depth & Fidelity (25), Export Freedom (20), Privacy & Data Sovereignty (20, core pillar), Stability & Polish (15).
  - Tiers: `editors-choice` (≥90, amber badge, ~12-15% of catalog), `highly-recommended` (80-89, emerald badge), `capable-utility` (70-79, sky/neutral badge), `emergency-only` (<70).
  - High product score awards up to +10 recommendation rank boost on homepage and category listings; evergreen stability bonus (+3) protects proven long-standing tools.
  - Category and detail pages feature hands-on lab notes snippets below tool descriptions for maximum user transparency.
- **ToolCard favicon**: Uses Google Favicon Service (`https://www.google.com/s2/favicons?domain={hostname}&sz=32`) with `loading="lazy"`. Falls back to hiding on error via inline `onerror`. Used on homepage list and ToolCard component.
- **Featured tools**: Admin can mark approved tools as "featured" for higher visibility:
  - `POST /api/admin/tool-feature` — toggle `isFeatured` + `featuredAt` (only approved tools)
  - Homepage: Featured tools get ★ gold star prefix in list item + +8 recommendation score boost (sorted higher)
  - ToolCard: `isFeatured` prop → gold border (`border-yellow-300`), pale yellow bg (`bg-yellow-50/30`), ★ star icon
  - Tool detail page: ★ Featured label next to NoLogin Verified
  - Data export: `featured` boolean field in tools.json, ★ marker after tool name in README
  - Rejecting a tool auto-clears `isFeatured` and `featuredAt`
  - Admin dashboard: Featured count stat card (yellow theme), ★ Featured filter button, Feature/Unfeature toggle per approved tool
- **Simplified tool submission**: Submissions via `/submit` and `POST /api/submit` require only `url` (required) and `submitterEmail` (optional). Intake applies `src/lib/submission-gates-core.mjs`: tracking params (`utm_*`, `fbclid`, `ref`, …) are stripped before storage; tunnels/previews, repository URLs, store listings, and blocked bulk submitters return 422; a URL whose site identity (host without `www.`, or `user.github.io/<project>`) already has any entry returns 409 (one entry per site). Full tool metadata (name, description, core_task, category, and tags) is automatically extracted and populated during review via `submission-review` (using `tool-evaluation` and `ego-browser`).
- **Status flow**: `pending` → `approved` (= NoLogin Verified) or `rejected`
  - Rejected tools can be resubmitted via `POST /api/resubmit` — resets to `pending`, clears `rejectionReason`
- **Badge navigation**: Tool detail "NoLogin Verified" label links to `/badge/{slug}`; verified tools show a CTA to get embed code
- **Badge styles**: 13 badge variants defined in `src/lib/badge.ts` (`BADGE_STYLES` + `ORIGINAL_BADGE`), organized in `BADGE_GROUPS`:
  - **Standard** (4): `flat` (default, 118×20), `flat-square` (118×20), `plastic` (116×18), `for-the-badge` (191×28) — left `#555` + right `#4c1`
  - **Social** (1): `social` (142×20) — pill shape, light left `#fafafa` + green right, border stroke
  - **Dark** (4): `flat-dark` (118×20), `flat-square-dark` (118×20), `plastic-dark` (116×18), `for-the-badge-dark` (191×28) — left `#2d2d2d` + right `#3fb950`
  - **Color** (3): `flat-blue` (118×20, `#07c`), `flat-purple` (118×20, `#8957e5`), `flat-orange` (118×20, `#fe7d37`) — left `#555` + colored right
  - **Original** (1): `/badge.svg` (160×28, white bg, legacy) — not in `BADGE_GROUPS`, shown as secondary option
  - `/badge.svg` is kept for backward compatibility; new embeds default to `flat`
  - **Shield icon**: All 12 badge variants (not original) include a shield+checkmark icon on the left side before "nologin" text, for brand recognition and verification authority:
    - 12×12 base size shield path with checkmark stroke, scaled per badge height (0.833× for plastic, 1× for flat/social, 1.333× for for-the-badge)
    - Dark backgrounds: white shield (`fill="#fff" fill-opacity="0.9"`) + background-colored checkmark stroke
    - Social (light `#fafafa` bg): green shield (`fill="#22c55e"`) + white checkmark stroke
  - All SVG badges have `<title>Verified by NoLoginTools.org</title>` and `aria-label="Verified by NoLoginTools.org"` for hover tooltip and accessibility
  - Embed code `<img>` tags include `title="Verified by NoLoginTools.org"` for native browser hover tooltip
- **API responses**: `{ ok: true, data: ... }` or `{ ok: false, error: "...", details: {...} }`
- **Badge page tabs**: `/badge/[slug]` uses `bare` layout (no Header/Footer) for a standalone certificate feel. Two tabs — "Verification" (default) and "Embed Code" (`#embed` hash). Tab switching is client-side vanilla JS with `hidden` class toggle.
  - **Verification tab** uses a certificate-style layout: brand link at top → shield SVG hero (green checkmark for approved, amber clock for pending) + "by nologin.tools" attribution → Certificate Details card with `bg-white border rounded-lg` → 2×2 Trust Signals grid → action buttons → attribution line. No glass-card, no blur glow, no gradients.
  - **Embed Code tab** includes a grouped style selector (Standard/Social/Dark/Color) for badge variants. Dark cards use `bg-neutral-900` preview background.
- **Admin auth**: Query param `?secret=ADMIN_SECRET`
- **Admin dashboard**: Tab-based SPA at `/admin?secret=...` with URL hash navigation (`#dashboard` / `#tools` / `#edits` / `#health` / `#export` / `#github`):
  - **Dashboard**: Stats overview (total/approved/pending/unstable/offline/featured) + recent submissions table
  - **Tools**: Full CRUD — status filter chips, search, pagination via `POST /api/admin/tools`; inline edit/reject forms; approve/reject/edit/delete/health-check actions
  - **Edits**: Pending edit suggestions review (approve & apply / reject)
  - **Health**: Health monitoring table for approved tools with manual "Run Check" button. "Run All Checks" bulk button runs all tools with 3 concurrent requests, shows real-time progress, supports cancel via `AbortController`, and displays summary toast on completion. "Check Abnormal" button (amber-styled) runs checks only for tools with unstable/offline/unknown status, showing live abnormal count; both bulk buttons share `abortController`/`isBulkRunning` state and disable each other + individual buttons during runs. Health table rows carry `data-status` attribute (`online`/`unstable`/`offline`/`unknown`) updated after each check for client-side filtering.
  - **Export**: Manual "Export Now" button + export history table (time, source cron/manual, tool count, files updated, status)
  - Toast notifications (success/error, 3s auto-dismiss), loading states on buttons, `confirm()` for destructive actions
- **Admin API endpoints** (all POST, require `secret`):
  - `POST /api/admin/tools` — list tools with status filter, search, pagination (20/page)
  - `POST /api/admin/tool-update` — edit tool fields and tags
  - `POST /api/admin/tool-delete` — delete tool (cascade cleans associations)
  - `POST /api/admin/health-check` — manually trigger health check for a tool; returns `isOnline` (raw single-check result) and `effectiveStatus` (`'online'|'unstable'|'offline'`)
  - `POST /api/admin/data-export` — manually trigger data export to GitHub (pushes tools.json + README.md with change detection), records to `data_exports` table
  - `POST /api/admin/export-history` — query recent export history (last 20 entries)
  - `POST /api/admin/github-fetch` — refresh GitHub repo metadata for a tool (uses authenticated API if `GITHUB_TOKEN` available: 5000 req/hr vs 60 req/hr)
  - `POST /api/admin/github-notify` — create GitHub Issue notifying repo of NoLogin Verified status; idempotent (`force=true` to resend); requires `GITHUB_TOKEN`, tool must be approved with `repoUrl`
- **Admin dashboard tabs**: Dashboard, Tools, Edits, Health, Export, GitHub — URL hash navigation (`#dashboard` / `#tools` / `#edits` / `#health` / `#export` / `#github`)
- **GitHub tab**: Two sections — "GitHub Data Refresh" (table with stars/forks/license/language, individual + bulk refresh, concurrency=2 with 1.2s delay) and "Badge Notification" (GitHub Issue creation for verified tools, individual + bulk notify, concurrency=3 with 0.5s delay). Bulk operations support cancel via `AbortController`.
- **Health check on submit**: Tools are health-checked on submission/resubmission via `ctx.waitUntil()`. Results stored in `health_checks` table, displayed on admin review page.
- **`ctx.waitUntil()` for background work**: In Cloudflare Workers, the execution context terminates after the Response is returned. Any fire-and-forget async work (health checks, archiving, etc.) **must** be registered with `locals.runtime.ctx.waitUntil(promise)` — otherwise the Promise will be killed before completion.
- **Health check User-Agent**: All health check fetch requests (`src/lib/health.ts` and `scripts/run-health-checks.mjs`, via `HEALTH_CHECK_USER_AGENT` in `src/lib/health-core.mjs`) include `User-Agent: 'NoLoginTools-HealthChecker/1.0'` to avoid WAF/bot-detection false positives (e.g. WolframAlpha 403). Badge detection uses `NoLoginTools-BadgeChecker/1.0`.
- **Health check HEAD→GET fallback**: `src/lib/health.ts` and `scripts/run-health-checks.mjs` try HEAD first; if it **throws** (network error) OR returns **non-ok status** (e.g. WolframAlpha returns 404 for HEAD), a GET retry follows with its own independent `AbortController` (each gets a full 10s timeout).
- **Health check HTTP status intelligence**: `isOnline` is determined by `isReachable(status)` — any HTTP response is considered "reachable" (server is up) except 404/410 which indicate the page is gone. This means 403 (WAF), 429 (rate limit), and 5xx (server error) all count as "online" since the server is responding. Network errors (DNS failure, timeout, connection refused) count as offline.
- **Health check three-level effective status**: `resolveEffectiveStatus(checks)` returns `EffectiveStatus | null` (`'online'|'unstable'|'offline'|null`). Uses fast-recovery rule: if latest check is within 48h and online → immediately `'online'`; if latest is offline → use all LIMIT 5 records (no second 48h filter) to distinguish `'offline'` (all offline) vs `'unstable'` (mixed); if latest check is older than 48h → `null`.
- **Health check tolerance**: Status uses the last 5 checks (`HEALTH_TOLERANCE = 5`) with a 48-hour freshness check on the most recent record only (`HEALTH_WINDOW_HOURS = 48`). If the latest check is older than 48h, status returns `null` ("No checks yet"). The fast-recovery design prevents false "unstable" states — tolerance is for preventing false offline (one timeout shouldn't mark offline), not for blocking recovery. The helper `resolveEffectiveStatus(checks)` in `src/lib/health.ts` is used by all display layers. The health-check API returns `isOnline` (raw) and `effectiveStatus` (three-level); client-side JS uses `effectiveStatus` for UI updates. The pure semantics (`isReachable`, `resolveEffectiveStatus`, `HEALTH_TOLERANCE`, `HEALTH_WINDOW_HOURS`) live in `src/lib/health-core.mjs`, shared by the Worker and the GitHub Actions runner.
- **Scheduled health checks** (GitHub Actions `.github/workflows/health-check.yml`, 01:00 + 13:00 UTC): `scripts/run-health-checks.mjs` checks **every** approved tool (concurrency 8, HEAD→GET, 10s timeout) and appends results to `health_checks` via the D1 REST API, so every tool always has an observation inside the 48h window. The report artifact lists offline tools and cross-host redirects for `health-patrol` review. (The Cloudflare cron worker was removed on 2026-09-16; the interim 30-tools/day agent patrol covered only ~19% of tools within 48h and is archived.)
- **GitHub metadata refresh**: `scripts/refresh-github-metadata.mjs` (agent patrol) or `POST /api/admin/github-fetch`.
- **Exported README badges**: The auto-generated `awesome-nologin-tools` README includes 5 shields.io badges on the first line + 1 self-hosted badge on a separate line below the title. First line: Awesome (static, pink `#fc60a8`), Tools count (dynamic from `tools.length`, green `#4c1`), License CC0 (static, grey), Website (static, blue), Submit a Tool (static, orange). Second line: NoLogin Verified (`/badges/flat.svg`, self-hosted, links to `/badge/awesome-nologin-tools`). `generateReadme()` lives in `src/pages/api/admin/data-export.ts`; the daily export runs via `.github/workflows/data-export.yml` (`scripts/export-awesome-list.mjs`).
- **Health check self-reference detection**: Cloudflare Workers cannot `fetch()` their own hostname (causes 522). `checkHealth(url, siteUrl?)` compares hostnames — if they match, it short-circuits with `{ isOnline: true, httpStatus: 200, responseTimeMs: 0 }`. All call sites pass `SITE_URL`. `scripts/run-health-checks.mjs` short-circuits `nologin.tools` the same way.
- **Export logging**: `scripts/export-awesome-list.mjs` always records to the `data_exports` table (`trigger_source: 'cron'` for the scheduled workflow), including error status and message.
- **Performance — Database indexes**: Three indexes exist for query performance: `idx_tools_status` on `tools(status)`, `idx_tags_tool_id` on `tags(tool_id)`, `idx_health_checks_tool_id_checked_at` on `health_checks(tool_id, checked_at)`.
- **Performance — JS-layer recommendation score**: The homepage recommendation score is computed in JavaScript (not SQL) using `computeScore()` in `src/data/loader.ts`. Badge weight (explicit +4, implicit +2), health score (+3 online), freshness (+1~5), product power boost (up to +10), evergreen stability bonus (+3 for mature 60d+ online tools), featured boost +5.
- **Performance — Batch queries**: Admin tools API (`/api/admin/tools`) and admin dashboard (`/admin`) use batch `inArray` queries for tags and health checks instead of per-tool N+1 queries.
- **Performance — ISR middleware**: `src/middleware.ts` implements Incremental Static Regeneration for `/tool/*` and `/badge/*`. For pages not found as static files: checks Cache API first → rewrites to `/ssr/tool/*` or `/ssr/badge/*` for D1 SSR → caches successful responses with 6h TTL via Cache API + `ctx.waitUntil()`.
- **Performance — Static-first architecture**: Homepage, known tool/badge pages, and sitemap are pre-rendered at build time (0 CPU). Data sourced from `src/data/build-data.json` generated by `scripts/fetch-build-data.mjs` via D1 REST API. Scheduled rebuilds every 6h keep data fresh.
- **Blog**: Astro Content Collections with `glob` loader. Markdown posts in `src/content/blog/`. Schema defined in `src/content.config.ts`. Blog list at `/blog`, posts at `/blog/[slug]`. Uses `prose` class (Tailwind Typography) for article content, styled to match retro minimalist design. Related posts shown at bottom (same-tag matching). Blog pages included in sitemap and Header/homepage navigation.
- **Blog JSON-LD**: List page has `Blog` + `BlogPosting` array. Post pages have `BlogPosting` (headline, datePublished, dateModified, author, publisher, keywords) + `BreadcrumbList` (Home > Blog > Title).
- **GEO — llms.txt & llms-full.txt**: `public/llms.txt` and `public/llms-full.txt` (following llmstxt.org specification) index directory purpose, core principles, 11 categories, verified tools, recommendation formula, and APIs for LLM ingestion. `sites/org/public/llms.txt` outlines organization authority, whitepapers, and research. Tests: `node --test scripts/__tests__/geo-llms.test.mjs` (6 cases).
- **GEO — AI Search Bot Directives**: `public/robots.txt` and `sites/org/public/robots.txt` explicitly configure access for generative AI crawlers (`PerplexityBot`, `OAI-SearchBot`, `ChatGPT-User`, `GPTBot`, `ClaudeBot`, `anthropic-ai`, `Google-Extended`, `Applebot-Extended`, `Meta-ExternalAgent`, `cohere-ai`), while protecting `/admin`, `/api/`, `/ssr/`, and declaring `llms-txt` alongside `sitemap.xml`. Tests: `node --test scripts/__tests__/seo-robots.test.mjs` (5 cases).
- **GEO & SEO — Tool Factsheet & Visible FAQ**: `ToolDetailPage.astro` renders an in-page Verification Details factsheet for rapid AI entity extraction and a visible FAQ section matching the `FAQPage` JSON-LD schema (preventing Google schema penalties and providing direct answer citations). Tests: `node --test scripts/__tests__/seo-geo-schema.test.mjs` (5 cases).
- **SEO — Homepage JSON-LD**: `WebSite` has `publisher` linking to `#organization`, `description`, `about` entity, and `Organization` includes `knowsAbout` topics.
- **SEO — SoftwareApplication JSON-LD**: Includes `isAccessibleForFree: true`, dynamic `applicationCategory` mapping (`AIApplication`, `DesignApplication`, etc.), `featureList`, `operatingSystem: 'All, Web Browser'`, `publisher: NoLoginTools.org`, `image` (OG image URL), `sameAs` (social/repo links), `keywords` (tag values), `offers.url` + `offers.availability`.
- **SEO — HSTS**: `Strict-Transport-Security: max-age=31536000; includeSubDomains` in `public/_headers`.
- **SEO — Web App Manifest**: `public/site.webmanifest` with minimal config, linked from Layout `<head>`.
- **SEO — robots.txt**: `public/robots.txt` blocks `/admin`, `/api/`, `/ssr/` from crawlers, welcomes AI search bots, and declares sitemap and llms-txt locations.
- **SEO — OG image**: Default OG image is `public/og-default.png` (1200×630, brand logo + tagline). Layout defaults to `/og-default.png`. Dynamic per-tool OG images generated at `/api/og/[slug]` using `satori` + `@resvg/resvg-wasm` (SSR, 6h cache). Layout accepts `ogImagePath` prop; `ToolDetailPage` passes `/api/og/${slug}`.
- **SEO — Content dates and evidence**: Tool `lastmod` and page `dateModified` use real metadata (`content_updated_at`), editorial/translation `contentUpdatedAt`, and tested-workflow `updatedAt`, with approval time as the historical fallback. Health checks, GitHub refreshes, rebuilds, and identical synchronization must not advance these dates. Canonical tag edits compare sets before recording a change. Informational pages without a reliable content date omit `lastmod`. Evaluation scores and catalog tags must not be converted into claims of observed network behavior, retention, community research, or export integrity. JSON-LD represents one editorial review; no aggregate user-rating counts may be fabricated. Use `privacy:Not Verified` when neither a tracker-free nor a privacy-focused claim is supported; the required privacy dimension must not force a positive privacy claim.
- **SEO — Layout props**: `Layout.astro` supports optional `canonicalOverride` (string path, resolves against `https://nologin.tools`), `publishedTime` (ISO date string for `article:published_time`), `modifiedTime` (ISO date string for `article:modified_time`), `articleTags` (string array for `article:tag` meta, used by blog posts), `ogImagePath` (path for dynamic OG image), and `noindex` (boolean, adds `<meta name="robots" content="noindex">`). Canonical URL uses `Astro.url.pathname` to strip query params. `ToolDetailPage` and `BadgeDetailPage` use `canonicalOverride` to ensure ISR pages (`/ssr/tool/*`, `/ssr/badge/*`) point canonical to `/tool/*` and `/badge/*`.
- **SEO — Sitemap multi-locale**: `sitemap.xml.ts` generates a `<url>` entry for every locale variant of every page (2 locales × N pages). Core logic extracted to `src/lib/sitemap.ts` (pure functions: `buildBlogTranslationMap`, `expandToAllLocales`, `generateHreflangLinks`). Non-blog pages expand to the two active locales (EN/ZH); blog posts only expand to locales with actual translations (determined by `buildBlogTranslationMap`). Each `<url>` includes hreflang links matching its available locales + `x-default` (English). Tests: `node --test scripts/__tests__/sitemap.test.mjs` (20 cases).
- **SEO — JSON-LD**: Homepage has `WebSite` + `SearchAction` (supports Sitelinks Searchbox). Tool detail pages have `SoftwareApplication` (with `offers`, `operatingSystem`, `datePublished`, `dateModified`) + `BreadcrumbList`. Badge pages have `BreadcrumbList`. About page has `Organization` + `BreadcrumbList`. Submit page has `BreadcrumbList`. Badge info page (`/badge`) has `FAQPage` + `HowTo`. Blog list page has `Blog` + `BreadcrumbList`. Blog post pages have `BlogPosting` (with `mainEntityOfPage`, `wordCount`) + `BreadcrumbList`. Category pages have `CollectionPage` (with `ItemList` mainEntity) + `BreadcrumbList`. All page-level JSON-LD schemas include `inLanguage` matching the current locale. BreadcrumbList and ItemList URLs are locale-aware (use `getLocalizedPath`).
- **SEO — Meta tags**: Layout includes `og:site_name`, `og:locale`, `twitter:site` (`@nologin_tools`), explicit `twitter:title`/`twitter:description`/`twitter:image`, `og:image:width`/`og:image:height`/`og:image:alt`, `theme-color` (`#22c55e`), `<link rel="sitemap">`, and `<link rel="preconnect">` for Google Fonts.
- **SEO — noindex on 404**: `NotFoundPage` passes `noindex` prop to Layout, adding `<meta name="robots" content="noindex">` to prevent 404 pages from being indexed by search engines.
- **SEO — Vary header**: `public/_headers` includes `Vary: Accept-Language` on all pages for CDN caching correctness with Accept-Language redirect. The middleware also sets `Vary: Accept-Language` on 302 redirect responses.
- **SEO — Security headers**: `public/_headers` sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (no camera/mic/geo).
- **SEO — Cache-Control**: `public/_headers` sets long-term cache for static assets: `/_astro/*` (1 year, immutable), `/blog/images/*` (30 days), `/favicon.svg`, `/og-default.png`, `/badges/*` (7 days each).
- **SEO — RSS feed**: `rss.xml.ts` generates RSS 2.0 feed with `atom:link` self-reference, English blog posts only, sorted by date descending. Posts with `heroImageQuery` include `<enclosure>` for hero images. Layout `<head>` includes `<link rel="alternate" type="application/rss+xml">`. Footer has RSS link.
- **SEO — HowTo schema**: `BadgeInfoPage.astro` includes `HowTo` JSON-LD alongside `FAQPage`, mapping the 4-step "For Creators" flow to `HowToStep` entries.
- **SEO — Sitemap image extension**: `sitemap.xml.ts` includes `xmlns:image` namespace and `<image:image>` tags for tool pages (OG images) and blog posts (hero images).
- **SEO — Blog OG images**: Blog posts with `heroImageQuery` use `/blog/images/{slug}/hero.jpg` as OG image instead of default. Multi-language posts use `originalSlug` to find the hero image.
- **SEO — Breadcrumbs**: Tool detail, badge detail, category, blog list, blog post, about, and submit pages have visible HTML `<nav aria-label="Breadcrumb">` with structured `<ol>` lists and BreadcrumbList JSON-LD. Tool: Home > {name}. Badge: Home > {name} > Verified/Pending. About: Home > About. Submit: Home > Submit.
- **SEO — Accessibility**: Header nav elements have `aria-label` ("Main navigation" / "Mobile navigation") and `aria-current="page"` on active nav items. Homepage category navigation has `aria-label` ("Category navigation"). Footer links wrapped in `<nav aria-label="Footer navigation">`.
- **SEO — apple-touch-icon**: `public/apple-touch-icon.png` (180×180) linked in Layout `<head>` for iOS home screen.
- **SEO — Blog article:tag**: Blog post pages include `<meta property="article:tag">` for each tag from frontmatter.
- **SEO — Category pages**: `/category/[slug]` landing pages for each of the 11 TAG_DEFINITIONS categories (AI, Design, etc.). Category slug utilities (`categoryToSlug`, `slugToCategory`) in `src/lib/tags.ts`. Homepage category headings link to category pages via "View all →". Category pages included in sitemap with priority 0.7. Tests: `node --test scripts/__tests__/category-pages.test.mjs` (9 cases).

## i18n (Internationalization)

- **Supported locales**: `en` (default, no URL prefix) and `zh` (URL prefix `/zh/`). Legacy retired locales (`ja`, `ko`, `es`, `fr`, `de`, `pt`) 301-redirect cleanly at the edge (`src/entrypoint.ts` / `src/lib/canonical-redirects.ts`).
- **Types**: `Locale` type and `LOCALES` array from `src/i18n/config.ts` (`['en', 'zh']`)
- **Core functions** (from `src/i18n/utils.ts`):
  - `t(locale, key, params?)` — synchronous translation lookup with English fallback and `{placeholder}` interpolation
  - `loadTranslations(locale)` — async loader, must be `await`ed in page frontmatter before calling `t()`
  - `getLocaleFromUrl(url)` — extract locale from URL pathname
  - `getLocalizedPath(path, locale)` — add locale prefix to path (no prefix for `en`)
  - `getPathWithoutLocale(path)` — strip locale prefix from path
- **UI string keys**: `{page/component}.{section}.{element}` convention (e.g. `home.hero.tagline`, `nav.tools`, `health.online`). Source of truth: `src/i18n/en.json`
- **Page architecture**: Each public page has a shared component (e.g. `HomePage.astro`) accepting a `locale` prop. English pages at root import the component with `locale="en"`. Multi-language pages at `[lang]/` use `getStaticPaths()` to enumerate non-default locales.
- **Adding a new page** checklist:
  1. Extract rendering logic into `src/components/XxxPage.astro` with `locale: Locale` prop
  2. Replace hardcoded English strings with `t(locale, 'xxx.yyy')` calls
  3. Add `await loadTranslations(locale)` in component frontmatter
  4. Use `getLocalizedPath()` for all internal links
  5. Pass `locale` to `Layout`, `Header`, `Footer`, and any sub-components
  6. Create English page at `src/pages/xxx.astro` → `<XxxPage locale="en" />`
  7. Create `src/pages/[lang]/xxx.astro` with `getStaticPaths()` filtering non-default locales
  8. Add new UI string keys to `src/i18n/en.json`
  9. If ISR needed, create `src/pages/ssr/[lang]/xxx/[slug].astro`
- **Tool description translations**: `src/data/translations/{locale}.json` — loaded by `getLocalizedDescription(tool, locale)` and `getLocalizedCoreTask(tool, locale)` in `loader.ts`
- **Blog translations**: Subdirectories in `src/content/blog/{locale}/` with `locale`, `originalSlug`, `sourceHash` frontmatter fields
- **Language switcher**: `LanguageSwitcher.astro` component, sets `lang` cookie for middleware preference persistence
- **Middleware**: Accept-Language auto-redirect (cookie → header → no redirect); ISR regex supports optional locale prefix
- **SEO**: `<html lang={locale}>`, hreflang `<link>` tags for all locales + x-default, sitemap `<xhtml:link>`, `og:locale` per locale
- **Tests**: `node --test scripts/__tests__/i18n-utils.test.mjs` — 29 test cases covering `t()`, `getLocaleFromUrl()`, `getLocalizedPath()`, `getPathWithoutLocale()`

## Commands

```bash
node scripts/fetch-build-data.mjs          # Fetch build data from D1 REST API
node scripts/fetch-build-data.mjs --mock   # Generate empty mock data (for CI/local dev)
pnpm dev                  # Start dev server (requires build-data.json)
pnpm build                # Build for production
pnpm preview              # Preview with wrangler pages dev
pnpm db:generate          # Generate Drizzle migration
pnpm db:migrate:local     # Apply migrations locally
pnpm db:migrate:remote    # Apply migrations to production D1
pnpm deploy               # Build + deploy to Cloudflare Pages
```

**Local development**: Run `node scripts/fetch-build-data.mjs` first to generate `src/data/build-data.json` (or `--mock` for empty data). When using `wrangler pages dev`, you may need to temporarily unset HTTP proxy: `unset HTTP_PROXY HTTPS_PROXY`.

## Environment Variables

| Variable | Purpose | Setup |
|----------|---------|-------|
| `SITE_URL` | Site URL | wrangler.jsonc vars |
| `ADMIN_SECRET` | Admin dashboard access | `wrangler secret put` |
| `GITHUB_TOKEN` | Data export to GitHub | `wrangler secret put` |
| `ARCHIVE_ORG_ACCESS_KEY` | web.archive.org auth | `wrangler secret put` |
| `ARCHIVE_ORG_SECRET_KEY` | web.archive.org auth | `wrangler secret put` |
| `RATE_LIMIT_MAX_SUBMISSIONS` | Max submissions per IP per window (default: 3) | wrangler.jsonc vars |
| `RATE_LIMIT_WINDOW_HOURS` | Rate limit window in hours (default: 24) | wrangler.jsonc vars |

**Operator credentials (local agents/scripts)**: put `ADMIN_SECRET` (and optionally `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`) in the gitignored `.env.local`. `scripts/lib/env.mjs` loads `.env.local` → `.dev.vars` → `.env` without overriding shell exports. All tool status/metadata writes from scripts and agents go through `scripts/lib/admin-api.mjs` (review/admin APIs); there is no SQL fallback.

## Database Schema

7 tables: `tools` (main), `tags` (key:value), `health_checks` (periodic), `badge_displays` (detection results), `edit_suggestions` (wiki mode), `data_exports` (export history), `github_notifications` (issue tracking).

- `tools.submitter_email`: Optional contact email from the submitter. Only displayed on the admin review page (not public). Validated as a proper email format (max 254 chars) when provided.
- **Social links** (all optional): `tools.twitter_url`, `tools.github_url`, `tools.discord_url` — validated on submit (twitter.com/x.com, github.com, discord.gg/discord.com). Displayed as plain text links on tool detail page and in admin dashboard.
- **Repository URL**: `tools.repo_url` — GitHub repo URL (e.g. `https://github.com/owner/repo`). When set, auto-adds `source:Open Source` tag. Triggers async GitHub API fetch for repo metadata.
- **GitHub cached data**: `tools.github_stars`, `tools.github_forks`, `tools.github_license`, `tools.github_language`, `tools.github_updated_at`, `tools.github_fetched_at` — fetched from GitHub REST API (unauthenticated, 60 req/hr) via `src/lib/github.ts` `fetchGitHubRepoData()`. Updated on submit/resubmit and when admin clicks "Refresh GitHub Data". Displayed as inline text on tool detail page.
- **GitHub notifications**: `github_notifications` table tracks Issue-based badge notifications sent to tool repos. One record per tool (`tool_id` UNIQUE), idempotent design — `status` is `created` (issue sent), `error` (failed, retryable), or `closed`. Stores `issue_url`, `issue_number`, `error_message`. Cascade-deletes with tool.

## Recommendation Score

```
score = badge_weight (0/5/10) + freshness (1/3/5) + health (0/1/3) + featured (0/8)
```

## Design System

- **Overall style**: Minimalist, text-first. No glass-card, no shadows, no gradients, no animations on public pages. Admin pages retain the modern SaaS style.
- Colors: white bg, neutral-950 text, green-500 verified/online, amber-500 pending/unstable, red-500 offline
- Font: system font stack
- Max width: **4xl (896px)** for all public pages (homepage, tool detail, submit, about, badge, 404). Admin uses 6xl.
- **Public page buttons**: `.btn-minimal` (text link with underline), `.btn-minimal-primary` (simple green solid, no shadow/hover-lift). Admin pages keep `.btn-primary` / `.btn-secondary` / `.btn-danger`.
- **Public page sections**: Use `border-b pb-6 mb-6` or `border-t pt-8` dividers instead of cards. No `glass-card` on public pages.
- **Tool detail page**: Single-column layout, inline favicon (w-6 h-6) next to title, plain text social links, comma-separated tags, `border-l-2 border-green-500` for core task, health/github/badge info below main content.
- **Header**: Plain `bg-white border-b`, compact `h-12`, no backdrop-blur, no shadow, no logo block (text-only brand name). Submit is a plain text nav link (same level as Tools/Badge/About), no bordered button. Font weights: `font-bold` brand, `font-medium` nav links.
- **Footer**: `max-w-4xl`, `mt-10 py-6`, minimal text.
- **Homepage list styles**: `.tool-item` (flex row, hover bg-neutral-50, border-bottom), `.category-heading` (bold, border-b-2 separator)
- **Chip variants**: `.chip` (base), `.chip-default` / `.chip-active` (states), `.chip-category` (blue), `.chip-toggle` (interactive form variant with check icon, used in TagPicker). Chips are used in TagPicker and admin; tool detail page uses plain text for tags.
- **TagPicker**: Uses checkboxes for all dimensions; single-select enforced via JS (allows deselect). Wrapper has `.tag-picker-container` for multi-instance isolation. Labels carry `data-tag-group` and `data-multi-select` attributes.
- **Admin styles**: `.admin-tab` / `.admin-tab-active` / `.admin-tab-inactive` (tab navigation), `.status-badge` + `.status-approved` / `.status-pending` / `.status-rejected` (pill badges), `.admin-table` (data tables). Admin retains `glass-card`, `btn-primary`, `btn-secondary`, `btn-danger`.
- **Spotlight Carousel** (deprecated, kept in CSS for potential reuse): `.spotlight-track`, `.spotlight-slide`, `.spotlight-slide-active`, `.spotlight-slide-exit`, `.spotlight-slide-enter-right` / `.spotlight-slide-enter-left`, `.spotlight-dot` / `.spotlight-dot-active`

## Blog Editorial Policy

Automated daily programmatic AI blog publishing has been decommissioned to prevent content saturation and ensure compliance with Google's helpful content guidelines. Blog posts are now created manually with original research, screenshots, and genuine evaluation. PRs continue to be validated by `blog-quality-check.yml` (`scripts/validate-blog-post.mjs`).

## Blog Syndication

Automated blog cross-posting triggered after Deploy workflow completes on main.

- **Architecture**: `blog-syndicate.yml` (`workflow_run` on Deploy + `workflow_dispatch`) runs `scripts/syndicate-blog.mjs`
- **Platforms**: Dev.to (full article with `canonical_url`), Mastodon (social post with hero image), Bluesky (social post with link card + thumbnail)
- **Detection**: `git diff HEAD~1 --name-only --diff-filter=A` — only newly added English blog posts (locale subdirectories excluded by git pathspec)
- **Dev.to**: Full markdown body, relative URLs converted to absolute, tag mapping (always includes `nologin` brand tag, max 4). Idempotent via `canonical_url` check.
- **Mastodon**: Hero image uploaded as media attachment via `/api/v2/media`, post with title + description + URL + hashtags. Image upload failure degrades to text-only.
- **Bluesky**: AT Protocol `createSession` → `uploadBlob` (thumbnail) → `createRecord` with rich text facets and external embed. 300 grapheme limit with truncation.
- **Error handling**: `Promise.allSettled` — each platform independent, partial success acceptable. GitHub Step Summary reports per-platform results. Exit 1 only if ALL fail.
- **Tests**: `node --test scripts/__tests__/syndicate-blog.test.mjs` — 29 test cases covering tag mapping, content formatting, facet building, frontmatter parsing
- **Secrets required**: `DEV_TO_API_KEY`, `MASTODON_INSTANCE_URL`, `MASTODON_ACCESS_TOKEN`, `BLUESKY_HANDLE`, `BLUESKY_APP_PASSWORD`

## CI/CD

- **Workflow**: `.github/workflows/deploy.yml`
- **Triggers**: push to `main` (ignoring `regression-ledger.json`, `reports/**`, `docs/**`, `*.md`) → deploy | PR to `main` → build check only | manual `workflow_dispatch` → deploy | **scheduled cron twice daily** (`0 4,16 * * *`) → rebuild with fresh D1 data
- **Jobs** (main branch / schedule / dispatch): `migrate` (only on `migrations/**` changes or `workflow_dispatch`) → `deploy-app` (fetch approved-only build data + refresh OTA extension index + build + `wrangler pages deploy`)
- **D1 Free-Tier Read Hygiene**:
  - `tools.site_key` (indexed via migration `0009`) powers O(log N) site-duplicate checks (`findSiteDuplicate`) without `url LIKE` table scans; `tools(submitter_ip_hash, submitted_at)` and `tools(submitter_email, submitted_at)` index rate limits.
  - `GET /api/queue` uses indexed `COUNT(*)` + `LIMIT` slices and 5-minute Cloudflare POP Cache API TTL (`s-maxage=300`).
  - `scripts/run-health-checks.mjs` bounds effective-status queries to 14 days (`idx_health_checks_checked_at`) and prunes observations older than 30 days.
  - Edge routing (`src/entrypoint.ts` & `src/middleware.ts`) imports only `src/data/approved-slugs.ts` (~15 KB), never full `build-data.json` or `tool-editorial.json`.
- **SEO Tier-1 Sitemap & Badge Links**:
  - `/sitemap-tools-{en,zh}.xml` apply Tier-1 Holdback (`src/lib/sitemap-tier.mjs`: `CADES ≥ 80`, `isFeatured`, or explicit badge; never `emergency-only` `<70`). Tools scoring `<70` emit `noindex`.
  - New badge embed snippets (`src/lib/badge-core.mjs`) link to indexable `/tool/{slug}` pages (legacy `/badge/{slug}` links remain supported by `detectBadgeDisplayType`).
- **Jobs** (PR): `build-check` only (mock build data + pnpm build)
- **D1 database_id**: Real ID stored directly in `wrangler.jsonc` (not sensitive — access requires API token)
- **GitHub Secrets required**: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`
- **Concurrency**: Same workflow + branch combo cancels in-progress runs
- **Observability**: The main app (`wrangler.jsonc`) has `"observability": { "enabled": true }` for Cloudflare Dashboard logs
- **Data freshness**: Static pages updated every 6h via scheduled rebuild. New tools between rebuilds served via ISR (SSR fallback + 6h Cache API TTL). Admin can trigger immediate rebuild via `workflow_dispatch`.

## NologinTools.org (Organization Site)

- **Location**: `sites/org/` — independent Astro project within the monorepo
- **Purpose**: Organization authority website at `https://nologintools.org`, publishing annual whitepapers (e.g. "The State of No-Login Web 2026"), organization identity, and research reports
- **Architecture**: Pure static Astro site — no database, no SSR, no cron, no i18n
- **Deployment**: `sites/org/wrangler.jsonc` → Cloudflare Pages project `nologintools-org`; deployed via `.github/workflows/deploy-org.yml` (triggers on `sites/org/**` changes)
- **Design**: Shares retro minimalist design language with main site (`ui-serif` body, `ui-monospace` headings, `#fdfdfc` bg, `green-500` brand, `retro-card`, `btn-retro`, `prose` typography). Max-width `3xl` (768px) for comfortable reading.
- **Content Collections**: `reports` collection (`sites/org/src/content/reports/`) with `ScholarlyArticle` JSON-LD, TOC generation, reading time, word count
- **SEO strategy**: Dual-site SEO topology — org site as **authority source** (Organization schema, ScholarlyArticle), main site as **execution platform** (WebSite, SoftwareApplication). Bidirectional dofollow links. `@id` fragment identifiers for cross-page schema references.
- **Cross-site links**: org → nologin.tools (5+ dofollow: hero, stats, footer, whitepaper body, about page); nologin.tools → org (footer "Project by NoLoginTools.org" already exists)
- **Pages**: `/` (home), `/about`, `/reports` (list), `/reports/[slug]` (detail), `/404`, `/sitemap.xml`
- **Commands**: `cd sites/org && pnpm dev` / `pnpm build` / `pnpm deploy`
- **Tests**: `node --test sites/org/scripts/__tests__/validate-report.test.mjs` — 14 test cases covering frontmatter validation, word count, headings, edge cases

## AI Review & Tool Curation Policy (Ego-Browser Verification)

To uphold the highest quality bar for **nologin.tools**, any AI assistant or agent performing tool evaluation, auditing, or submission review **MUST** follow these mandatory rules:

1. **Mandatory Ego-Browser Dogfooding**:
   - AI agents must NOT judge a tool purely by its metadata, title, or description.
   - AI agents **MUST invoke `ego-browser`** (or the standardized inspection harness `node scripts/inspect-tool-dogfood.mjs <URL>`) to navigate to the live website, interact with the UI, and verify the core workflow firsthand.
   - Check specifically for:
     - **Bait-and-Switch**: Does clicking "Download", "Export", or "Copy" suddenly demand login/signup or email? Does it lock down after 1 use?
     - **Intrusive Ads & Dark Patterns**: Does it feature deceptive fake "Download" buttons, interstitial ads, or unclosable popups?
     - **Architecture & Local Processing**: Does the tool run client-side (WebAssembly, Web Worker, HTML5 Canvas, WebRTC) or send files to private backends?
    - **Concurrency & Resource Management Guardrail**:
      - Browser testing must be strictly serialized (**Concurrency = 1**). Never spawn parallel subagents to execute `ego-browser` simultaneously.
      - Every browser session MUST close its TaskSpace upon completion via `await task.finish({ keep: [] })`.
      - Use `node scripts/clean-browser-spaces.mjs` to inspect or clean up orphan browser spaces if system responsiveness degrades.
2. **Five-Dimension Scorecard (25 Points)**:
   - **No-Login Completeness (1–5)**: 5 = fully unrestricted without account; 1 = bait-and-switch / paywall.
   - **Privacy & Architecture (1–5)**: 5 = local-first / Wasm / open-source; 3 = cloud server but privacy-respecting; 1 = heavy tracking / unclear privacy.
   - **Utility & Independence (1–5)**: 5 = high-utility universal problem solver; 2–3 = niche or toy; 1 = doorway page / matrix slice / spam.
   - **Clean UX & Design (1–5)**: 5 = modern, distraction-free; 1 = ad-cluttered, broken styling.
   - **Health & Stability (1–5)**: 5 = fast HTTPS on dedicated domain; 1–2 = hobby subdomains, frequent timeouts, or 404s.
3. **Decisions & Operational Roles**:
   - **Tier S/A (≥ 22 pts)**: Top Rated Benchmark. High recommendation score boost. (Note: **Featured ★** is strictly an editorial operational badge reserved for ~8 canonical gems; high rating does NOT automatically grant Featured).
   - **Tier B (16–21 pts)**: Approved / Kept.
   - **Tier C (< 16 pts)**: Delist / Hard Reject.

## Local Agent Operations (Review & Contextual Translation Policy)

All ongoing operational tasks — including submission auditing, dogfooding, approval, database updates, and multi-language translation — are to be performed directly by the **Local AI Agent** rather than outsourced to mechanical scripts or third-party translation APIs:

1. **Agent-Authored Contextual Translation (EN + ZH)**:
   - Because the Local Agent performs live dogfooding with `ego-browser`, it possesses deep context on what each tool actually does, how it works, and its privacy characteristics.
   - When a tool is approved, the Local Agent directly writes bilingual `en` + `zh` editorial entries into `src/data/tool-editorial.json` and Chinese listing copy into `src/data/translations/zh.json`.
   - Standard (non-badge) pending submissions require **CADES overall ≥ 78** with clear functional differentiation to prevent directory dilution.
   - Each entry contains:
     - `description`: 1–2 natural, fluent sentences explaining the core value, highlighting its zero-login / local-first / privacy nature using idiomatic localized phrasing (e.g. 纯前端/免登录/无需注册, ブラウザ完結/ログイン不要, 로그인 없이/로컬 처리, sin registro/en el navegador, sans inscription/côté client, ohne Anmeldung/lokal, sem login/no navegador).
     - `coreTask`: A concise, action-oriented verb phrase summarizing what the user achieves.
2. **End-to-End Autonomous Pipeline**:
   - When new submissions arrive or backlog is reviewed:
     1. Agent runs `ego-browser` to dogfood and score the tool.
     2. Agent updates D1 database status (`approved` or `rejected` with clear reason).
     3. Agent crafts authentic translations across 7 languages directly into `src/data/translations/`.
     4. Agent refreshes `build-data.json`, verifies tests (`pnpm test`), and ensures clean builds (`pnpm run build`).

