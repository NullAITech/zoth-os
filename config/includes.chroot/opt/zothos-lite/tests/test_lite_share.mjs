import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const LiteShare = require('../public/lite_share.js');

test('parseLiteView reads mood+tab, drops invalid', () => {
  assert.deepEqual(
    LiteShare.parseLiteView('?mood=ALERT&tab=tabAI'),
    { mood: 'ALERT', tab: 'tabAI' }
  );
  assert.equal(LiteShare.parseLiteView('?mood=SLEEPY&tab=tabNowhere'), null);
  assert.equal(LiteShare.parseLiteView('?mood=guard'), null); // labels are not ids: strict match only
  assert.deepEqual(LiteShare.parseLiteView('?tab=tabZothNet'), { tab: 'tabZothNet' });
  assert.equal(LiteShare.parseLiteView(''), null);
});

test('buildLiteQuery emits minimal URLs (defaults omitted)', () => {
  assert.equal(LiteShare.buildLiteQuery({ mood: 'IDLE', tab: 'tabAmnesic' }), '');
  assert.equal(LiteShare.buildLiteQuery({ mood: 'REASONING', tab: 'tabAmnesic' }), '?mood=REASONING');
  assert.equal(LiteShare.buildLiteQuery({ mood: 'IDLE', tab: 'tabPersistence' }), '?tab=tabPersistence');
  assert.equal(LiteShare.buildLiteQuery({ mood: 'nope', tab: 'nope' }), '');
});

test('build/parse round-trip', () => {
  const o = { mood: 'TRANSMITTING', tab: 'tabModular' };
  assert.deepEqual(LiteShare.parseLiteView(LiteShare.buildLiteQuery(o)), o);
});

test('MOODS and TABS match the studio controls', () => {
  assert.deepEqual(LiteShare.MOODS, ['IDLE', 'THINKING', 'REASONING', 'ALERT', 'AMNESIC', 'TRANSMITTING']);
  assert.deepEqual(LiteShare.TABS, ['tabAmnesic', 'tabAI', 'tabPersistence', 'tabZothNet', 'tabModular']);
});
