// @ts-check
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  getBadgeEmbedCode,
  getBadgeWeight,
  detectBadgeDisplayType,
} from '../../src/lib/badge-core.mjs';

describe('getBadgeEmbedCode', () => {
  it('generates markdown snippet formatted for GitHub READMEs linking to indexable /tool/{slug}', () => {
    const code = getBadgeEmbedCode('excalidraw-com', 'https://nologin.tools', 'flat');
    assert.equal(
      code.markdown,
      '[![NoLogin Verified](https://nologin.tools/badges/flat.svg)](https://nologin.tools/tool/excalidraw-com "Verified by NoLoginTools.org")'
    );
  });

  it('generates svg embed snippet with official title attribute linking to /tool/{slug}', () => {
    const code = getBadgeEmbedCode('excalidraw-com', 'https://nologin.tools', 'flat');
    assert.ok(code.svg.includes('title="Verified by NoLoginTools.org"'));
    assert.ok(code.svg.includes('alt="NoLogin Verified"'));
    assert.ok(code.svg.includes('href="https://nologin.tools/tool/excalidraw-com"'));
    assert.equal(detectBadgeDisplayType(code.svg), 'explicit');
    assert.equal(detectBadgeDisplayType('<a href="https://nologin.tools/badge/excalidraw-com"><img src="https://nologin.tools/badges/flat.svg"></a>'), 'explicit');
  });

  it('generates correct style paths for different variants', () => {
    const flatSquare = getBadgeEmbedCode('test-tool', 'https://nologin.tools', 'flat-square');
    assert.ok(flatSquare.markdown.includes('/badges/flat-square.svg'));

    const social = getBadgeEmbedCode('test-tool', 'https://nologin.tools', 'social');
    assert.ok(social.markdown.includes('/badges/social.svg'));

    const dark = getBadgeEmbedCode('test-tool', 'https://nologin.tools', 'flat-dark');
    assert.ok(dark.markdown.includes('/badges/flat-dark.svg'));

    const original = getBadgeEmbedCode('test-tool', 'https://nologin.tools', 'original');
    assert.ok(original.markdown.includes('/badge.svg'));
  });

  it('falls back to default flat badge when given unknown style', () => {
    // @ts-ignore
    const code = getBadgeEmbedCode('test-tool', 'https://nologin.tools', 'unknown-style');
    assert.ok(code.markdown.includes('/badges/flat.svg'));
  });
});

describe('getBadgeWeight', () => {
  it('awards +4 algorithm boost for explicit badge display', () => {
    assert.equal(getBadgeWeight('explicit'), 4);
  });

  it('awards +2 algorithm boost for implicit meta/link display', () => {
    assert.equal(getBadgeWeight('implicit'), 2);
  });

  it('awards 0 boost for none or missing badge', () => {
    assert.equal(getBadgeWeight('none'), 0);
    assert.equal(getBadgeWeight(null), 0);
    assert.equal(getBadgeWeight(undefined), 0);
  });
});
