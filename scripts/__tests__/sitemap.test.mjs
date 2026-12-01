import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');

// Pure JS mirrors of src/lib/sitemap.ts & src/i18n/utils.ts for unit testing
const DEFAULT_LOCALE = 'en';
const INDEXABLE_LOCALES = ['en', 'zh'];

function getLocalizedPath(path, locale) {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return cleanPath;
  const localized = `/${locale}${cleanPath}`;
  return localized.endsWith('/') && localized.length > 1 ? localized.slice(0, -1) : localized;
}

function buildBlogTranslationMap(posts) {
  const map = new Map();
  for (const post of posts) {
    const isTranslation = post.id.includes('/');
    if (!isTranslation) {
      const slug = post.id;
      if (!map.has(slug)) map.set(slug, new Set());
      map.get(slug).add('en');
    } else {
      const slug = post.data.originalSlug || post.id.split('/').pop();
      const locale = post.data.locale || post.id.split('/')[0];
      if (!map.has(slug)) map.set(slug, new Set());
      map.get(slug).add(locale);
      map.get(slug).add('en');
    }
  }
  return map;
}

function expandToAllLocales(pages, blogTranslationMap) {
  const entries = [];
  for (const page of pages) {
    const pageAvailableLocales = page.availableLocales;
    if (page.isBlogPost && blogTranslationMap) {
      const slug = page.url.replace(/^\/blog\//, '');
      const availableLocales = pageAvailableLocales || blogTranslationMap.get(slug) || new Set(['en']);
      for (const locale of INDEXABLE_LOCALES) {
        if (!availableLocales.has(locale)) continue;
        entries.push({
          url: getLocalizedPath(page.url, locale),
          priority: page.priority,
          changefreq: page.changefreq,
          lastmod: page.lastmodByLocale?.[locale] ?? page.lastmod,
          englishPath: page.url,
          availableLocales,
          imageUrl: page.imageUrl,
        });
      }
    } else {
      const availableLocales = pageAvailableLocales || new Set(INDEXABLE_LOCALES);
      for (const locale of INDEXABLE_LOCALES) {
        if (!availableLocales.has(locale)) continue;
        entries.push({
          url: getLocalizedPath(page.url, locale),
          priority: page.priority,
          changefreq: page.changefreq,
          lastmod: page.lastmodByLocale?.[locale] ?? page.lastmod,
          englishPath: page.url,
          availableLocales: pageAvailableLocales,
          imageUrl: page.imageUrl,
        });
      }
    }
  }
  return entries;
}

function generateHreflangLinks(path, siteUrl, availableLocales) {
  const locales = availableLocales
    ? INDEXABLE_LOCALES.filter((l) => availableLocales.has(l))
    : [...INDEXABLE_LOCALES];

  const links = locales.map((locale) => {
    const href = `${siteUrl}${getLocalizedPath(path, locale)}`;
    return `    <xhtml:link rel="alternate" hreflang="${locale}" href="${href}"/>`;
  });

  links.push(
    `    <xhtml:link rel="alternate" hreflang="x-default" href="${siteUrl}${getLocalizedPath(path, DEFAULT_LOCALE)}"/>`
  );

  return links.join('\n');
}

// ===================== TESTS =====================

describe('buildBlogTranslationMap', () => {
  it('returns empty map for empty input', () => {
    const result = buildBlogTranslationMap([]);
    assert.equal(result.size, 0);
  });

  it('maps English post to Set containing en', () => {
    const posts = [{ id: 'welcome', data: {} }];
    const result = buildBlogTranslationMap(posts);
    assert.equal(result.size, 1);
    assert.deepEqual(result.get('welcome'), new Set(['en']));
  });

  it('maps translated post with originalSlug', () => {
    const posts = [
      { id: 'welcome', data: {} },
      { id: 'zh/welcome', data: { locale: 'zh', originalSlug: 'welcome' } },
    ];
    const result = buildBlogTranslationMap(posts);
    assert.equal(result.size, 1);
    assert.deepEqual(result.get('welcome'), new Set(['en', 'zh']));
  });

  it('maps translated post without originalSlug (derives from id)', () => {
    const posts = [
      { id: 'hello-world', data: {} },
      { id: 'ja/hello-world', data: { locale: 'ja' } },
    ];
    const result = buildBlogTranslationMap(posts);
    assert.deepEqual(result.get('hello-world'), new Set(['en', 'ja']));
  });

  it('merges multiple locale translations for same slug', () => {
    const posts = [
      { id: 'welcome', data: {} },
      { id: 'zh/welcome', data: { locale: 'zh', originalSlug: 'welcome' } },
      { id: 'ja/welcome', data: { locale: 'ja', originalSlug: 'welcome' } },
      { id: 'ko/welcome', data: { locale: 'ko', originalSlug: 'welcome' } },
    ];
    const result = buildBlogTranslationMap(posts);
    assert.equal(result.size, 1);
    assert.deepEqual(result.get('welcome'), new Set(['en', 'zh', 'ja', 'ko']));
  });

  it('handles translated post even if English post is missing', () => {
    const posts = [
      { id: 'zh/orphan-post', data: { locale: 'zh', originalSlug: 'orphan-post' } },
    ];
    const result = buildBlogTranslationMap(posts);
    assert.deepEqual(result.get('orphan-post'), new Set(['en', 'zh']));
  });

  it('handles multiple distinct blog posts', () => {
    const posts = [
      { id: 'post-a', data: {} },
      { id: 'post-b', data: {} },
      { id: 'zh/post-a', data: { locale: 'zh', originalSlug: 'post-a' } },
    ];
    const result = buildBlogTranslationMap(posts);
    assert.equal(result.size, 2);
    assert.deepEqual(result.get('post-a'), new Set(['en', 'zh']));
    assert.deepEqual(result.get('post-b'), new Set(['en']));
  });
});

describe('expandToAllLocales', () => {
  it('expands a single non-blog page to indexable locale entries (en, zh)', () => {
    const pages = [{ url: '/about', priority: '0.5', changefreq: 'monthly' }];
    const entries = expandToAllLocales(pages);
    assert.equal(entries.length, 2);
    assert.deepEqual(entries.map((e) => e.url), ['/about', '/zh/about']);
  });

  it('English locale entry has no prefix', () => {
    const pages = [{ url: '/tool/excalidraw-com', priority: '0.8', changefreq: 'weekly' }];
    const entries = expandToAllLocales(pages);
    const en = entries.find((e) => e.url === '/tool/excalidraw-com');
    assert.ok(en);
    assert.equal(en.englishPath, '/tool/excalidraw-com');
  });

  it('non-English locale entry has locale prefix without trailing slash', () => {
    const pages = [
      { url: '/', priority: '1.0', changefreq: 'daily' },
      { url: '/tool/excalidraw-com', priority: '0.8', changefreq: 'weekly' },
    ];
    const entries = expandToAllLocales(pages);
    assert.ok(entries.some((e) => e.url === '/zh'));
    const zh = entries.find((e) => e.url === '/zh/tool/excalidraw-com');
    assert.ok(zh);
    assert.equal(zh.englishPath, '/tool/excalidraw-com');
  });

  it('preserves lastmod and lastmodByLocale in expanded entries', () => {
    const pages = [
      {
        url: '/',
        priority: '1.0',
        changefreq: 'daily',
        lastmod: '2026-01-01',
        lastmodByLocale: { en: '2026-10-01', zh: '2026-11-01' },
      },
    ];
    const entries = expandToAllLocales(pages);
    assert.equal(entries.find((e) => e.url === '/')?.lastmod, '2026-10-01');
    assert.equal(entries.find((e) => e.url === '/zh')?.lastmod, '2026-11-01');
  });

  it('blog post with availableLocales expands only to available indexable locales', () => {
    const pages = [
      { url: '/blog/welcome', priority: '0.7', changefreq: 'weekly', isBlogPost: true },
    ];
    const blogMap = new Map([['welcome', new Set(['en', 'zh', 'ja'])]]);
    const entries = expandToAllLocales(pages, blogMap);
    assert.equal(entries.length, 2);
    const urls = entries.map((e) => e.url);
    assert.deepEqual(urls, ['/blog/welcome', '/zh/blog/welcome']);
  });

  it('blog post not in translation map defaults to en only', () => {
    const pages = [
      { url: '/blog/unknown', priority: '0.7', changefreq: 'weekly', isBlogPost: true },
    ];
    const blogMap = new Map();
    const entries = expandToAllLocales(pages, blogMap);
    assert.equal(entries.length, 1);
    assert.equal(entries[0].url, '/blog/unknown');
  });

  it('non-blog pages honor explicit availableLocales (e.g., EN-only tool)', () => {
    const pages = [
      {
        url: '/tool/when2meet-com',
        priority: '0.8',
        changefreq: 'weekly',
        availableLocales: new Set(['en']),
      },
    ];
    const entries = expandToAllLocales(pages);
    assert.equal(entries.length, 1);
    assert.deepEqual(entries.map((entry) => entry.url), ['/tool/when2meet-com']);
    assert.deepEqual(entries[0].availableLocales, new Set(['en']));
  });
});

describe('generateHreflangLinks', () => {
  const siteUrl = 'https://nologin.tools';

  it('generates indexable locales (en, zh) + x-default links by default', () => {
    const result = generateHreflangLinks('/about', siteUrl);
    const lines = result.split('\n');
    assert.equal(lines.length, 3);
    assert.ok(result.includes('hreflang="en" href="https://nologin.tools/about"'));
    assert.ok(result.includes('hreflang="zh" href="https://nologin.tools/zh/about"'));
    assert.ok(result.includes('hreflang="x-default" href="https://nologin.tools/about"'));
  });

  it('limited availableLocales generates only indexable subset + x-default', () => {
    const available = new Set(['en']);
    const result = generateHreflangLinks('/tool/en-only', siteUrl, available);
    const lines = result.split('\n');
    assert.equal(lines.length, 2); // en + x-default
    assert.ok(result.includes('hreflang="en"'));
    assert.ok(result.includes('hreflang="x-default"'));
    assert.ok(!result.includes('hreflang="zh"'));
  });

  it('root path generates trailing-slash-free /zh hreflang URL', () => {
    const result = generateHreflangLinks('/', siteUrl);
    assert.ok(result.includes('hreflang="en" href="https://nologin.tools/"'));
    assert.ok(result.includes('hreflang="zh" href="https://nologin.tools/zh"'));
  });
});

describe('sitemap image extension & OG crawl bloat prevention', () => {
  it('expandToAllLocales passes through real editorial imageUrl for blog posts', () => {
    const pages = [
      { url: '/blog/welcome', priority: '0.7', changefreq: 'weekly', isBlogPost: true, imageUrl: '/blog/images/welcome/hero.jpg' },
    ];
    const blogMap = new Map([['welcome', new Set(['en', 'zh'])]]);
    const entries = expandToAllLocales(pages, blogMap);
    assert.equal(entries.length, 2);
    assert.ok(entries.every((e) => e.imageUrl === '/blog/images/welcome/hero.jpg'));
  });

  it('entries without imageUrl (such as tool pages) have undefined imageUrl', () => {
    // Synthetic /api/og/{slug} banners are intentionally excluded from tool sitemaps
    // so Googlebot crawls HTML tool pages instead of 820+ SSR image endpoints.
    const pages = [{ url: '/tool/excalidraw-com', priority: '0.8', changefreq: 'weekly' }];
    const entries = expandToAllLocales(pages);
    assert.ok(entries.every((e) => e.imageUrl === undefined));
  });

  it('sitemap-[part].xml.ts omits synthetic /api/og/ imageUrl on tool entries', () => {
    const subSitemapSrc = readFileSync(resolve(ROOT, 'src/pages/sitemap-[part].xml.ts'), 'utf-8');
    assert.ok(!subSitemapSrc.includes('`/api/og/'), 'Tool sitemap entries must not declare synthetic /api/og/ imageUrl');
    assert.ok(subSitemapSrc.includes('/blog/images/${slug}/hero.jpg'), 'Real blog hero images remain supported');
  });
});

describe('segmented sitemapindex & built sub-sitemaps', () => {
  it('sitemap.xml.ts renders <sitemapindex> for hubs, blog, tools-en, tools-zh', () => {
    const indexSrc = readFileSync(resolve(ROOT, 'src/pages/sitemap.xml.ts'), 'utf-8');
    const libSrc = readFileSync(resolve(ROOT, 'src/lib/sitemap.ts'), 'utf-8');
    assert.ok(indexSrc.includes('renderSitemapIndexXml'), 'sitemap.xml.ts must render <sitemapindex>');
    assert.ok(indexSrc.includes("}, '2026-01-01');"), 'Must initialize lastmod accumulator to 2026-01-01');
    assert.ok(
      libSrc.includes("['hubs', 'blog', 'tools-en', 'tools-zh']"),
      'SITEMAP_PARTS must define hubs, blog, tools-en, tools-zh'
    );
  });

  it('validates built dist/sitemap.xml and all 4 child sitemaps when dist/ is present', () => {
    const indexPath = resolve(ROOT, 'dist/sitemap.xml');
    if (!existsSync(indexPath)) return;

    const indexXml = readFileSync(indexPath, 'utf-8');
    if (!indexXml.includes('<sitemapindex')) return;

    const expectedParts = [
      'sitemap-hubs.xml',
      'sitemap-blog.xml',
      'sitemap-tools-en.xml',
      'sitemap-tools-zh.xml',
    ];

    for (const fileName of expectedParts) {
      assert.ok(
        indexXml.includes(`<loc>https://nologin.tools/${fileName}</loc>`),
        `sitemap.xml must reference https://nologin.tools/${fileName}`
      );
      const childPath = resolve(ROOT, 'dist', fileName);
      assert.ok(existsSync(childPath), `Built child sitemap must exist: ${childPath}`);
    }

    const lastmods = [...indexXml.matchAll(/<lastmod>([^<]+)<\/lastmod>/g)].map((m) => m[1]);
    assert.equal(lastmods.length, 4, 'Each of the 4 child sitemaps must declare <lastmod>');
    for (const d of lastmods) {
      assert.match(
        d,
        /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z)?$/,
        `Valid W3C lastmod required, got ${d}`
      );
    }

    const allPageUrls = new Set();
    for (const fileName of expectedParts) {
      const childXml = readFileSync(resolve(ROOT, 'dist', fileName), 'utf-8');
      assert.ok(childXml.includes('<urlset'), `${fileName} must be a <urlset>`);
      assert.ok(childXml.includes('xmlns:xhtml="http://www.w3.org/1999/xhtml"'), `${fileName} must declare xhtml namespace`);
      assert.ok(childXml.includes('hreflang="x-default"'), `${fileName} must include hreflang links`);

      const locs = [...childXml.matchAll(/<loc>(https:\/\/nologin\.tools[^<]*)<\/loc>/g)].map((m) => m[1]);
      assert.ok(locs.length > 0, `${fileName} must contain indexable URLs`);
      for (const loc of locs) {
        assert.ok(!allPageUrls.has(loc), `Duplicate <loc> across sub-sitemaps: ${loc}`);
        allPageUrls.add(loc);
      }

      if (fileName === 'sitemap-tools-en.xml') {
        assert.ok(!childXml.includes('/api/og/'), 'sitemap-tools-en.xml must not contain /api/og/ image bloat');
        assert.ok(!childXml.includes('<image:image>'), 'sitemap-tools-en.xml must not contain synthetic <image:image>');
        assert.ok(locs.every((u) => u.startsWith('https://nologin.tools/tool/')), 'sitemap-tools-en.xml must only list EN /tool/* pages');
      }
      if (fileName === 'sitemap-tools-zh.xml') {
        assert.ok(!childXml.includes('/api/og/'), 'sitemap-tools-zh.xml must not contain /api/og/ image bloat');
        assert.ok(!childXml.includes('<image:image>'), 'sitemap-tools-zh.xml must not contain synthetic <image:image>');
        assert.ok(locs.every((u) => u.startsWith('https://nologin.tools/zh/tool/')), 'sitemap-tools-zh.xml must only list ZH /zh/tool/* pages');
      }
    }
  });
});
