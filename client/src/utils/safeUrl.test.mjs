import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeUrl, safeTel } from './safeUrl.js';

test('blocks dangerous schemes and tricks', () => {
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', 'vbscript:x', 'data:text/html,<script>1</script>', 'data:image/svg+xml;base64,AAAA', 'file:///etc/passwd', 'blob:https://x/1', '//evil.example/x.png', '\\\\evil\\x', '/../etc/passwd', 'https://user:pw@evil.example/x', 'ftp://x/y', 'https://', '', null, undefined, 42, {}]) {
    assert.equal(safeUrl(bad), '', JSON.stringify(bad));
  }
});

test('allows legitimate URLs', () => {
  for (const good of ['https://example.com/a.png', 'http://example.com/a.png', '/uploads/categories/cat-1.webp', '/Menu%20Categories/Image%20(1).png', '/img/a b.png']) {
    assert.equal(safeUrl(good), good, good);
  }
});

test('relative paths can be disallowed (e.g. map links)', () => {
  assert.equal(safeUrl('/uploads/x.png', { allowRelative: false }), '');
  assert.equal(safeUrl('https://maps.google.com/?q=x', { allowRelative: false }), 'https://maps.google.com/?q=x');
});

test('safeTel strips everything but digits and +', () => {
  assert.equal(safeTel('+92 300-1234567'), 'tel:+923001234567');
  assert.equal(safeTel('javascript:alert(1)'), undefined);
  assert.equal(safeTel(''), undefined);
});
