import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizePathname } from '../../src/lib/pathname.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const orgRoot = join(__dirname, '../..');

describe('Standards Specification Validation (NLW-STD-001)', () => {
  const standardsPath = join(orgRoot, 'src/pages/standards.astro');

  it('standards.astro should exist', () => {
    assert.ok(existsSync(standardsPath), 'standards.astro does not exist');
  });

  const content = readFileSync(standardsPath, 'utf-8');

  it('should define NLW-STD-001 identifier and active status', () => {
    assert.match(content, /NLW-STD-001/);
    assert.match(content, /Active \/ Adopted/);
  });

  it('should have Schema.org TechArticle structured data', () => {
    assert.match(content, /@type':\s*'TechArticle'/);
    assert.match(content, /https:\/\/nologintools\.org\/standards#article/);
    assert.match(content, /https:\/\/nologintools\.org\/#organization/);
  });

  it('should cover all seven core sections', () => {
    assert.match(content, /1\.\s+Abstract &amp; Scope/);
    assert.match(content, /2\.\s+The Three Core Principles \(Normative\)/);
    assert.match(content, /3\.\s+The 3-Tier Trust &amp; Verification Hierarchy/);
    assert.match(content, /4\.\s+Badge Technical Specification/);
    assert.match(content, /5\.\s+Automated Verification Engine &amp; Crawler Protocol/);
    assert.match(content, /6\.\s+Anti-Gaming, Cloaking &amp; Revocation Protocol/);
    assert.match(content, /7\.\s+Public Audit Trail &amp; Archival Footprint/);
  });

  it('should define the 3-tier trust hierarchy', () => {
    assert.match(content, /Directory Listed/);
    assert.match(content, /Certified by NoLoginTools\.org/);
    assert.match(content, /Badge Verified Active/);
    assert.match(content, /ranking boost/i);
  });

  it('should document badge technical specifications', () => {
    assert.match(content, /flat/);
    assert.match(content, /flat-square/);
    assert.match(content, /plastic/);
    assert.match(content, /for-the-badge/);
    assert.match(content, /social/);
    assert.match(content, /aria-label="Verified by NoLoginTools\.org"/);
    assert.match(content, /&lt;title&gt;Verified by NoLoginTools\.org&lt;\/title&gt;/);
  });

  it('should document crawler User-Agents and anti-gaming rules', () => {
    assert.match(content, /NoLoginTools-BadgeChecker\/1\.0/);
    assert.match(content, /NoLoginTools-HealthChecker\/1\.0/);
    assert.match(content, /User-Agent Cloaking/);
    assert.match(content, /Bait-and-Switch Gating/);
  });

  it('should reference public audit repositories and archives', () => {
    assert.match(content, /awesome-nologin-tools/);
    assert.match(content, /Wayback Machine/);
  });
});

describe('Ecosystem Integration & Cross-linking', () => {
  it('Header.astro should link to /standards', () => {
    const header = readFileSync(join(orgRoot, 'src/components/Header.astro'), 'utf-8');
    assert.match(header, /href="\/standards"/);
  });

  it('Footer.astro should link to /standards', () => {
    const footer = readFileSync(join(orgRoot, 'src/components/Footer.astro'), 'utf-8');
    assert.match(footer, /href="\/standards"/);
  });

  it('index.astro should reference /standards in body and schema', () => {
    const index = readFileSync(join(orgRoot, 'src/pages/index.astro'), 'utf-8');
    assert.match(index, /href="\/standards"/);
    assert.match(index, /https:\/\/nologintools\.org\/standards/);
  });

  it('about.astro should link to /standards', () => {
    const about = readFileSync(join(orgRoot, 'src/pages/about.astro'), 'utf-8');
    assert.match(about, /href="\/standards"/);
  });

  it('sitemap.xml.ts should include /standards', () => {
    const sitemap = readFileSync(join(orgRoot, 'src/pages/sitemap.xml.ts'), 'utf-8');
    assert.match(sitemap, /url:\s*'\/standards'/);
  });

  it('public/llms.txt should list NLW-STD-001 standard URL', () => {
    const llms = readFileSync(join(orgRoot, 'public/llms.txt'), 'utf-8');
    assert.match(llms, /https:\/\/nologintools\.org\/standards/);
  });

  it('astro.config.mjs must pair trailingSlash: never with build.format: file to prevent Cloudflare Pages 308/301 redirect loops', () => {
    const astroConfig = readFileSync(join(orgRoot, 'astro.config.mjs'), 'utf-8');
    assert.match(astroConfig, /trailingSlash:\s*'never'/);
    assert.match(astroConfig, /format:\s*'file'/);
  });

  it('index.astro must not declare a fake SearchAction on static /reports', () => {
    const index = readFileSync(join(orgRoot, 'src/pages/index.astro'), 'utf-8');
    assert.doesNotMatch(index, /SearchAction/);
    assert.doesNotMatch(index, /search_term_string/);
  });
});

function getLatestMtimeMs(targetPath) {
  const st = statSync(targetPath);
  if (!st.isDirectory()) return st.mtimeMs;
  let latest = st.mtimeMs;
  for (const entry of readdirSync(targetPath, { withFileTypes: true })) {
    const childMax = getLatestMtimeMs(join(targetPath, entry.name));
    if (childMax > latest) latest = childMax;
  }
  return latest;
}

function collectHtmlFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectHtmlFiles(full));
    } else if (entry.name.endsWith('.html')) {
      results.push(full);
    }
  }
  return results.sort();
}

describe('Pathname Normalization Helper', () => {
  it('strips .html suffixes, index.html, and trailing slashes cleanly', () => {
    assert.equal(normalizePathname('/'), '/');
    assert.equal(normalizePathname(''), '/');
    assert.equal(normalizePathname('/index.html'), '/');
    assert.equal(normalizePathname('/about.html'), '/about');
    assert.equal(normalizePathname('/about/'), '/about');
    assert.equal(normalizePathname('/standards.html'), '/standards');
    assert.equal(normalizePathname('/reports.html'), '/reports');
    assert.equal(normalizePathname('/reports/index.html'), '/reports');
    assert.equal(
      normalizePathname('/reports/state-of-no-login-web-2026.html'),
      '/reports/state-of-no-login-web-2026'
    );
  });
});

describe('Built HTML Canonical, OG URL & JSON-LD Validation', () => {
  const distDir = join(orgRoot, 'dist');

  before(() => {
    const distIndex = join(distDir, 'index.html');
    const srcLatest = Math.max(
      getLatestMtimeMs(join(orgRoot, 'src')),
      getLatestMtimeMs(join(orgRoot, 'public')),
      statSync(join(orgRoot, 'astro.config.mjs')).mtimeMs
    );
    const needsBuild = !existsSync(distIndex) || statSync(distIndex).mtimeMs < srcLatest;
    if (needsBuild) {
      execFileSync('pnpm', ['--dir', orgRoot, 'build'], {
        stdio: 'pipe',
        env: { ...process.env, COREPACK_ENABLE_DOWNLOAD_PROMPT: '0' },
      });
    }
  });

  const expectedCanonicals = [
    ['index.html', 'https://nologintools.org/', '/'],
    ['about.html', 'https://nologintools.org/about', '/about'],
    ['standards.html', 'https://nologintools.org/standards', '/standards'],
    ['reports.html', 'https://nologintools.org/reports', '/reports'],
    [
      'reports/state-of-no-login-web-2026.html',
      'https://nologintools.org/reports/state-of-no-login-web-2026',
      '/reports',
    ],
  ];

  for (const [relFile, expectedUrl, expectedActiveNavHref] of expectedCanonicals) {
    it(`${relFile} emits exact self-canonical and og:url (${expectedUrl}) and active nav state`, () => {
      const filePath = join(distDir, relFile);
      assert.ok(existsSync(filePath), `Expected built file ${relFile} to exist`);
      const html = readFileSync(filePath, 'utf-8');

      const canonicalMatch = html.match(/<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?>/);
      assert.ok(canonicalMatch, `${relFile} is missing <link rel="canonical">`);
      assert.equal(canonicalMatch[1], expectedUrl, `${relFile} canonical mismatch`);

      const ogUrlMatch = html.match(/<meta\s+property="og:url"\s+content="([^"]+)"\s*\/?>/);
      assert.ok(ogUrlMatch, `${relFile} is missing <meta property="og:url">`);
      assert.equal(ogUrlMatch[1], expectedUrl, `${relFile} og:url mismatch`);

      const navMatch = html.match(/<nav aria-label="Main navigation"[\s\S]*?<\/nav>/);
      assert.ok(navMatch, `${relFile} is missing main navigation`);
      const activeLinks = [...navMatch[0].matchAll(/<a\s+href="([^"]+)"\s+class="([^"]+)"/g)]
        .filter(([, , cls]) => cls.includes('underline'))
        .map(([, href]) => href);
      assert.deepEqual(
        activeLinks,
        [expectedActiveNavHref],
        `${relFile} should highlight only ${expectedActiveNavHref} in Header nav`
      );
    });
  }

  it('404.html emits noindex, follow and extensionless /404 canonical', () => {
    const html = readFileSync(join(distDir, '404.html'), 'utf-8');
    assert.match(html, /<meta\s+name="robots"\s+content="noindex, follow"\s*\/?>/);
    assert.match(html, /<link\s+rel="canonical"\s+href="https:\/\/nologintools\.org\/404"\s*\/?>/);
  });

  it('contains ZERO .html" occurrences in canonical, og:url, JSON-LD, or anywhere across all built HTML files', () => {
    const htmlFiles = collectHtmlFiles(distDir);
    assert.ok(htmlFiles.length >= 6, `Expected at least 6 built HTML files, found ${htmlFiles.length}`);

    for (const filePath of htmlFiles) {
      const rel = relative(distDir, filePath);
      const html = readFileSync(filePath, 'utf-8');

      const canonicalTags = html.match(/<link[^>]*rel="canonical"[^>]*>/g) || [];
      assert.equal(canonicalTags.length, 1, `${rel} must have exactly 1 canonical tag`);
      for (const tag of canonicalTags) {
        assert.ok(!tag.includes('.html"'), `${rel} canonical contains .html": ${tag}`);
      }

      const ogUrlTags = html.match(/<meta[^>]*property="og:url"[^>]*>/g) || [];
      assert.equal(ogUrlTags.length, 1, `${rel} must have exactly 1 og:url tag`);
      for (const tag of ogUrlTags) {
        assert.ok(!tag.includes('.html"'), `${rel} og:url contains .html": ${tag}`);
      }

      const ldBlocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
      for (const [, rawJson] of ldBlocks) {
        assert.ok(!rawJson.includes('.html"'), `${rel} JSON-LD contains .html": ${rawJson}`);
        assert.ok(!rawJson.includes('.html#'), `${rel} JSON-LD contains .html#: ${rawJson}`);
        const parsed = JSON.parse(rawJson);
        assert.ok(parsed, `${rel} JSON-LD should parse cleanly`);
      }

      assert.ok(!html.includes('.html"'), `${rel} contains unexpected .html" reference`);
    }
  });

  it('dist/sitemap.xml contains exact extensionless canonical locs and zero .html URLs', () => {
    const sitemapXml = readFileSync(join(distDir, 'sitemap.xml'), 'utf-8');
    assert.ok(!sitemapXml.includes('.html'), 'sitemap.xml must not contain .html URLs');
    const locs = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    assert.deepEqual(locs, [
      'https://nologintools.org/',
      'https://nologintools.org/about',
      'https://nologintools.org/standards',
      'https://nologintools.org/reports',
      'https://nologintools.org/reports/state-of-no-login-web-2026',
    ]);
  });

  function decodeHtmlEntities(str) {
    return str
      .replace(/&amp;/g, '&')
      .replace(/&#38;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&mdash;/g, '—')
      .replace(/&ndash;/g, '–')
      .replace(/&rarr;/g, '→');
  }

  function extractHeadMeta(html, label) {
    const titleMatch = html.match(/<title>([^<]+)<\/title>/);
    assert.ok(titleMatch, `${label} is missing <title>`);
    const descMatch = html.match(/<meta\s+name="description"\s+content="([^"]+)"\s*\/?>/);
    assert.ok(descMatch, `${label} is missing <meta name="description">`);
    return {
      title: decodeHtmlEntities(titleMatch[1].trim()),
      description: decodeHtmlEntities(descMatch[1].trim()),
    };
  }

  it('Homepage dist/index.html has high-CTR SERP <title> (<=68 chars), <meta description> (145-160 chars), and above-the-fold 580+ Finder/category CTAs', () => {
    const html = readFileSync(join(distDir, 'index.html'), 'utf-8');
    const { title, description } = extractHeadMeta(html, 'index.html');

    assert.ok(title.length <= 68, `Homepage <title> exceeds 68 chars (${title.length}): "${title}"`);
    assert.equal(
      (title.match(/NoLoginTools\.org/g) || []).length,
      1,
      `Homepage <title> must include NoLoginTools.org exactly once: "${title}"`
    );
    assert.match(title, /580\+/, 'Homepage <title> must highlight 580+ catalog hook');
    assert.match(title, /No-Login Tools/i, 'Homepage <title> must match "no login tools" SERP intent');

    assert.ok(
      description.length >= 145 && description.length <= 160,
      `Homepage <meta description> must be 145-160 chars (got ${description.length}): "${description}"`
    );
    assert.match(description, /580\+/, 'Homepage <meta description> must highlight 580+ tools');
    assert.match(description, /no-login/i, 'Homepage <meta description> must include no-login keyword');
    assert.match(description, /NLW-STD-001/, 'Homepage <meta description> must cite NLW-STD-001 standard');

    // Above-the-fold Hero CTA bar into Finder & top category hubs
    const heroMatch = html.match(/<!-- Hero -->[\s\S]*?<\/section>/) || html.match(/<section[^>]*>[\s\S]*?<\/section>/);
    assert.ok(heroMatch, 'Homepage must contain Hero section');
    const heroHtml = heroMatch[0];
    assert.match(heroHtml, /Browse 580\+ Verified No-Login Tools/);
    for (const hubHref of [
      'https://nologin.tools/finder',
      'https://nologin.tools/category/ai',
      'https://nologin.tools/category/development',
      'https://nologin.tools/category/design',
      'https://nologin.tools/category/privacy',
    ]) {
      assert.ok(heroHtml.includes(`href="${hubHref}"`), `Homepage Hero must link directly to ${hubHref}`);
    }
  });

  it('2026 Whitepaper dist/reports/state-of-no-login-web-2026.html has high-CTR SERP <title> (<=68 chars), <meta description> (145-160 chars), v1.2 metadata, and preserved March 2026 cohort', () => {
    const html = readFileSync(join(distDir, 'reports/state-of-no-login-web-2026.html'), 'utf-8');
    const { title, description } = extractHeadMeta(html, 'reports/state-of-no-login-web-2026.html');

    assert.ok(title.length <= 68, `Whitepaper <title> exceeds 68 chars (${title.length}): "${title}"`);
    assert.match(title, /2026/, 'Whitepaper <title> must include 2026');
    assert.match(title, /580\+/, 'Whitepaper <title> must include 580+ catalog figure');
    assert.match(title, /No-Login Web/i, 'Whitepaper <title> must include No-Login Web');
    assert.match(title, /No-Signup Tools/i, 'Whitepaper <title> must include No-Signup Tools hook');

    assert.ok(
      description.length >= 145 && description.length <= 160,
      `Whitepaper <meta description> must be 145-160 chars (got ${description.length}): "${description}"`
    );
    assert.match(description, /580\+/, 'Whitepaper <meta description> must cite 580+ tools');
    assert.match(description, /74%/, 'Whitepaper <meta description> must highlight 74% signup drop-off hook');

    // Verify JSON-LD ScholarlyArticle reflects updatedAt 2026-12-07 and 580+ citation
    const ldMatch = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    assert.ok(ldMatch, 'Whitepaper must include JSON-LD');
    const [articleLd] = JSON.parse(ldMatch[1]);
    assert.equal(articleLd['@type'], 'ScholarlyArticle');
    assert.equal(articleLd.dateModified, '2026-12-07');
    assert.match(articleLd.headline, /580\+/);
    assert.match(articleLd.citation[0].description, /580\+/);

    // Version v1.2 and historical March 2026 launch cohort (140 tools) preserved
    assert.match(html, /v1\.2/);
    assert.match(html, /Profile of 140 Verified No-Login Tools/);
  });

  it('All built pages keep SERP <title> <= 68 chars without duplicate brand suffixes', () => {
    for (const [relFile] of expectedCanonicals) {
      const html = readFileSync(join(distDir, relFile), 'utf-8');
      const { title } = extractHeadMeta(html, relFile);
      assert.ok(title.length > 10 && title.length <= 68, `${relFile} <title> out of bounds (${title.length}): "${title}"`);
      assert.ok(
        (title.match(/NoLoginTools\.org/g) || []).length <= 1,
        `${relFile} <title> contains duplicate NoLoginTools.org: "${title}"`
      );
    }
  });
});

function collectTextFiles(dir) {
  const allowedExts = ['.astro', '.md', '.ts', '.mjs', '.txt', '.json'];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectTextFiles(full));
    } else if (allowedExts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results.sort();
}

describe('580+ Catalog Figure Consistency Across sites/org', () => {
  it('contains zero stale 350+/380+/387+/410+ catalog counts anywhere in sites/org/src or sites/org/public', () => {
    const files = [
      ...collectTextFiles(join(orgRoot, 'src')),
      ...collectTextFiles(join(orgRoot, 'public')),
    ];
    assert.ok(files.length >= 15, 'Should scan all source and public text files in sites/org');

    for (const filePath of files) {
      const rel = relative(orgRoot, filePath);
      const text = readFileSync(filePath, 'utf-8');
      assert.doesNotMatch(
        text,
        /\b(?:300|350|380|387|410)\+/,
        `${rel} still contains a stale catalog count (300+/350+/380+/387+/410+)`
      );
      assert.doesNotMatch(
        text,
        /over 1,000 web tools/i,
        `${rel} still contains stale "over 1,000 web tools" phrasing`
      );
    }
  });

  it('surfaces consistent 580+ verified catalog figures across core pages, whitepaper, and llms.txt', () => {
    const required580Files = [
      'src/pages/index.astro',
      'src/pages/about.astro',
      'src/pages/standards.astro',
      'src/pages/reports/[slug].astro',
      'src/content/reports/state-of-no-login-web-2026.md',
      'public/llms.txt',
    ];

    for (const rel of required580Files) {
      const text = readFileSync(join(orgRoot, rel), 'utf-8');
      assert.match(text, /580\+/, `${rel} must cite 580+ verified catalog figure`);
    }
  });
});
