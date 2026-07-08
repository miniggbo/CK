import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildPresetDetailPath,
  normalizeAppPath,
  parsePresetRoute
} from './preset-route.js';

test('buildPresetDetailPath builds a preset detail path from an id', () => {
  assert.equal(buildPresetDetailPath('growth-balance'), '/presets/growth-balance');
});

test('buildPresetDetailPath encodes reserved characters in the preset id', () => {
  assert.equal(buildPresetDetailPath('custom plan/1'), '/presets/custom%20plan%2F1');
});

test('normalizeAppPath keeps the presets index path unchanged', () => {
  assert.equal(normalizeAppPath('/presets'), '/presets');
});

test('normalizeAppPath maps preset detail paths back to the presets section', () => {
  assert.equal(normalizeAppPath('/presets/growth-balance'), '/presets');
});

test('normalizeAppPath trims a trailing slash for non-root paths', () => {
  assert.equal(normalizeAppPath('/reports/'), '/reports');
});

test('parsePresetRoute returns detail state for preset detail paths', () => {
  assert.deepEqual(parsePresetRoute('/presets/custom%20plan%2F1'), {
    basePath: '/presets',
    isDetail: true,
    path: '/presets/custom%20plan%2F1',
    presetId: 'custom plan/1'
  });
});

test('parsePresetRoute returns list state for the presets index path', () => {
  assert.deepEqual(parsePresetRoute('/presets'), {
    basePath: '/presets',
    isDetail: false,
    path: '/presets',
    presetId: ''
  });
});

test('parsePresetRoute ignores unrelated routes', () => {
  assert.deepEqual(parsePresetRoute('/manual'), {
    basePath: '/manual',
    isDetail: false,
    path: '/manual',
    presetId: ''
  });
});
