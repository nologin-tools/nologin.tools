// @ts-check
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripTypeScriptTypes } from 'node:module';
import {
  generateAwesomeReadme,
  buildExportToolsList,
  categoryToSlug,
} from '../export-awesome-list.mjs';
import { createGitHubNotificationIssue } from '../../src/lib/github.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '../..');
const TAG_DEFS = JSON.parse(readFileSync(resolve(ROOT, 'scripts/tag-definitions.json'), 'utf-8'));
const CATEGORY_ORDER = TAG_DEFS.find((/** @type {{ key: string }} */ d) => d.key === 'category').values;

/**
 * Extract and compile generateReadme from src/pages/api/admin/data-export.ts
 * so we can assert 100% runtime output parity with generateAwesomeReadme.
 */
function loadDataExportGenerateReadme() {
  const tsSource = readFileSync(resolve(ROOT, 'src/pages/api/admin/data-export.ts'), 'utf-8');
  const fnStart = tsSource.indexOf('export function generateReadme(');
  const fnEnd = tsSource.indexOf('async function pushToGithub(');
  assert.ok(fnStart !== -1 && fnEnd > fnStart, 'generateReadme must exist in data-export.ts');

  const snippetTs = tsSource
    .slice(fnStart, fnEnd)
    .replace(/^export\s+/, '');
  const snippetJs = stripTypeScriptTypes(snippetTs);
  const factory = new Function('CATEGORY_ORDER', 'categoryToSlug', `${snippetJs}\nreturn generateReadme;`);
  return factory(CATEGORY_ORDER, categoryToSlug);
}

describe('export-awesome-list & data-export parity', () => {
  const sampleTools = [
    {
      slug: 'excalidraw-com',
      name: 'Excalidraw',
      url: 'https://excalidraw.com',
      description: 'Virtual collaborative whiteboard',
      coreTask: 'Draw diagrams on a canvas',
      category: 'Design',
      featured: true,
      badge: 'explicit',
      repoUrl: 'https://github.com/excalidraw/excalidraw',
      githubStars: 85000,
    },
    {
      slug: 'squoosh-app',
      name: 'Squoosh',
      url: 'https://squoosh.app',
      description: 'Image compression in browser',
      coreTask: 'Compress images in browser',
      category: 'Media',
      featured: false,
      badge: 'none',
      repoUrl: null,
      githubStars: null,
    },
    {
      slug: 'misc-tool-io',
      name: 'MiscTool',
      url: 'https://misctool.io',
      description: 'Quick scratch utility',
      coreTask: 'Run quick scratch utility',
      category: null,
      featured: false,
      badge: 'none',
      repoUrl: null,
      githubStars: null,
    },
  ];

  it('generates valid markdown structure, fixes /badge link, and adds hub & tool deep links', () => {
    const md = generateAwesomeReadme(sampleTools);

    assert.ok(md.includes('# Awesome NoLogin Tools'));
    assert.ok(md.includes('badge/Tools-3-4c1'));
    // Must fix broken /badge/awesome-nologin-tools 404 link -> /badge
    assert.ok(!md.includes('/badge/awesome-nologin-tools'), 'Must not link to 404 /badge/awesome-nologin-tools');
    assert.ok(
      md.includes('[![NoLogin Verified](https://nologin.tools/badges/flat.svg)](https://nologin.tools/badge)'),
      'Must link top verified badge to https://nologin.tools/badge'
    );

    // Must include Curated Hubs & Empirical Benchmarks section with key deep links
    assert.ok(md.includes('## Curated Hubs & Empirical Benchmarks'));
    assert.ok(md.includes('https://nologin.tools/finder'));
    assert.ok(md.includes('https://nologin.tools/lab'));
    assert.ok(md.includes('https://nologintools.org/reports/state-of-no-login-web-2026'));

    // All 11 standard category hubs linked in Curated Hubs
    for (const cat of CATEGORY_ORDER) {
      const slug = categoryToSlug(cat);
      assert.ok(
        md.includes(`[${cat}](https://nologin.tools/category/${slug})`),
        `Must link category ${cat} to /category/${slug}`
      );
    }

    // Top alternatives & comparisons
    for (const path of [
      '/alternative/canva',
      '/alternative/kapwing',
      '/alternative/devtoys',
      '/alternative/photoshop',
      '/alternative/chatgpt',
      '/compare/it-tools-vs-cyberchef',
      '/compare/excalidraw-vs-tldraw',
      '/compare/pairdrop-vs-sharedrop',
    ]) {
      assert.ok(md.includes(`https://nologin.tools${path}`), `Must deep-link to ${path}`);
    }

    // Category section callouts (present categories link to /category/{slug}; Other skips callout)
    assert.ok(
      md.includes(
        '## Design\n\n> Browse all 1 verified Design tools & CADES scores → **[nologin.tools/category/design](https://nologin.tools/category/design)**\n\n'
      )
    );
    assert.ok(
      md.includes(
        '## Media\n\n> Browse all 1 verified Media tools & CADES scores → **[nologin.tools/category/media](https://nologin.tools/category/media)**\n\n'
      )
    );
    assert.ok(md.includes('## Other\n\n- **[MiscTool](https://misctool.io)**'));
    assert.ok(!md.includes('nologin.tools/category/other'), 'Must not link to non-existent /category/other');

    // Featured ★, explicit badge 🛡️, repo stars, and per-tool Lab Review deep link
    assert.ok(md.includes('Excalidraw ★ 🛡️'));
    assert.ok(md.includes('([Source](https://github.com/excalidraw/excalidraw) ⭐85000)'));
    assert.ok(md.includes(' · [Lab Review](https://nologin.tools/tool/excalidraw-com)'));
    assert.ok(md.includes(' · [Lab Review](https://nologin.tools/tool/squoosh-app)'));
    assert.ok(md.includes(' · [Lab Review](https://nologin.tools/tool/misc-tool-io)'));
    assert.ok(md.includes('## License'));
  });

  it('adds reviewUrl to exported tools.json entries while preserving existing fields', () => {
    const exported = buildExportToolsList([
      {
        slug: 'excalidraw-com',
        name: 'Excalidraw',
        url: 'https://excalidraw.com',
        description: 'Virtual collaborative whiteboard',
        coreTask: 'Draw diagrams on a canvas',
        tags: [{ tagKey: 'category', tagValue: 'Design' }],
        isFeatured: true,
        badgeDisplayType: 'explicit',
        repoUrl: 'https://github.com/excalidraw/excalidraw',
        githubStars: 85000,
      },
    ]);

    assert.equal(exported.length, 1);
    assert.deepEqual(exported[0], {
      slug: 'excalidraw-com',
      name: 'Excalidraw',
      url: 'https://excalidraw.com',
      reviewUrl: 'https://nologin.tools/tool/excalidraw-com',
      description: 'Virtual collaborative whiteboard',
      coreTask: 'Draw diagrams on a canvas',
      category: 'Design',
      featured: true,
      badge: 'explicit',
      repoUrl: 'https://github.com/excalidraw/excalidraw',
      githubStars: 85000,
    });
  });

  it('maintains 100% README output parity and reviewUrl field parity with data-export.ts', () => {
    const generateReadme = loadDataExportGenerateReadme();
    assert.equal(
      generateReadme(sampleTools),
      generateAwesomeReadme(sampleTools),
      'data-export.ts generateReadme output must identically match export-awesome-list.mjs generateAwesomeReadme'
    );

    const dataExportSrc = readFileSync(resolve(ROOT, 'src/pages/api/admin/data-export.ts'), 'utf-8');
    assert.ok(!dataExportSrc.includes('/badge/awesome-nologin-tools'));
    assert.ok(dataExportSrc.includes('reviewUrl: `https://nologin.tools/tool/${t.slug}`'));
  });
});

describe('createGitHubNotificationIssue category deep link', () => {
  it('includes category directory link when valid category is passed', async () => {
    const originalFetch = globalThis.fetch;
    /** @type {any} */
    let capturedPayload = null;
    globalThis.fetch = async (_url, init) => {
      capturedPayload = JSON.parse(String(init?.body || '{}'));
      return new Response(
        JSON.stringify({ html_url: 'https://github.com/excalidraw/excalidraw/issues/1', number: 1 }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      const res = await createGitHubNotificationIssue(
        'excalidraw',
        'excalidraw',
        'Excalidraw',
        'https://excalidraw.com',
        'excalidraw-com',
        'https://nologin.tools',
        'ghp_test_token',
        'Design'
      );
      assert.equal(res?.issueNumber, 1);
      assert.ok(capturedPayload?.body.includes('- **Directory Listing**: [https://nologin.tools/tool/excalidraw-com](https://nologin.tools/tool/excalidraw-com)'));
      assert.ok(
        capturedPayload?.body.includes(
          '- **Design Category Directory**: [https://nologin.tools/category/design](https://nologin.tools/category/design)'
        )
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('remains backward-compatible when category is omitted or Other', async () => {
    const originalFetch = globalThis.fetch;
    /** @type {string[]} */
    const bodies = [];
    globalThis.fetch = async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body || '{}')).body);
      return new Response(
        JSON.stringify({ html_url: 'https://github.com/owner/repo/issues/2', number: 2 }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    };

    try {
      await createGitHubNotificationIssue(
        'owner',
        'repo',
        'MyTool',
        'https://mytool.dev',
        'mytool-dev',
        'https://nologin.tools',
        'ghp_test_token'
      );
      await createGitHubNotificationIssue(
        'owner',
        'repo',
        'MyTool',
        'https://mytool.dev',
        'mytool-dev',
        'https://nologin.tools',
        'ghp_test_token',
        'Other'
      );
      assert.equal(bodies.length, 2);
      for (const body of bodies) {
        assert.ok(!body.includes('Category Directory'));
        assert.ok(body.includes('- **Directory Listing**: [https://nologin.tools/tool/mytool-dev](https://nologin.tools/tool/mytool-dev)'));
      }
    } finally {
      globalThis.fetch = originalFetch;
    }

    const notifySrc = readFileSync(resolve(ROOT, 'src/pages/api/admin/github-notify.ts'), 'utf-8');
    assert.ok(notifySrc.includes("and(eq(tags.toolId, toolId), eq(tags.tagKey, 'category'))"));
  });
});
