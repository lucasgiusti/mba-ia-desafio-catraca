import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decide } from '../src/sales/gateway.js';

function range(card, scale = 1) {
  const lo = decide(card, { scale, random: () => 0 });
  const hi = decide(card, { scale, random: () => 1 });
  assert.equal(lo.outcome, hi.outcome);
  return { outcome: lo.outcome, min: lo.delayMs, max: hi.delayMs };
}

test('final 0001 aprova em 2 a 4,5 s', () => {
  assert.deepEqual(range('4000000000000001'), { outcome: 'approved', min: 2000, max: 4500 });
});

test('final 0002 recusa rápido', () => {
  assert.deepEqual(range('4000000000000002'), { outcome: 'declined', min: 2000, max: 4500 });
});

test('final 0003 aprova lento', () => {
  assert.deepEqual(range('4000000000000003'), { outcome: 'approved', min: 30000, max: 39500 });
});

test('final 0004 recusa lento', () => {
  assert.deepEqual(range('4000000000000004'), { outcome: 'declined', min: 30000, max: 39500 });
});

test('outros finais recusam rápido', () => {
  for (const card of ['4000000000000005', '4000000000009999', '4000000000000000']) {
    assert.deepEqual(range(card), { outcome: 'declined', min: 2000, max: 4500 });
  }
});

test('escala reduz o atraso', () => {
  assert.deepEqual(range('4000000000000001', 0.01), { outcome: 'approved', min: 20, max: 45 });
  assert.deepEqual(range('4000000000000003', 0.01), { outcome: 'approved', min: 300, max: 395 });
});
