import test from 'node:test';
import assert from 'node:assert/strict';

import { rangePercent, rangeStyle } from '../src/range-style.js';

test('rangePercent maps minimum values to zero fill', () => {
  assert.equal(rangePercent(0, 0, 100), '0%');
  assert.equal(rangePercent(20, 20, 35), '0%');
});

test('rangePercent maps values across the configured range', () => {
  assert.equal(rangePercent(50, 0, 100), '50%');
  assert.equal(rangePercent(100, 0, 500), '20%');
  assert.equal(rangePercent(27.5, 20, 35), '50%');
});

test('rangePercent clamps out-of-range and invalid values', () => {
  assert.equal(rangePercent(-5, 0, 100), '0%');
  assert.equal(rangePercent(150, 0, 100), '100%');
  assert.equal(rangePercent('bad', 0, 100), '0%');
});

test('rangeStyle exposes the CSS custom property used by sliders', () => {
  assert.deepEqual(rangeStyle(0, 0, 100), { '--range-value': '0%' });
});
