import test from 'node:test';
import assert from 'node:assert/strict';

import { mergePresetLibraryPreservingDrafts } from '../src/preset-library-sync.js';

test('keeps dirty local preset values when server refresh returns old values', () => {
  const localDraft = {
    id: 'growth-balance',
    dirty: true,
    global: { led_pwm1: 80 }
  };
  const serverPreset = {
    id: 'growth-balance',
    dirty: false,
    global: { led_pwm1: 20 }
  };

  const result = mergePresetLibraryPreservingDrafts([serverPreset], [localDraft]);

  assert.equal(result[0], localDraft);
  assert.equal(result[0].global.led_pwm1, 80);
});

test('uses server preset when there is no local draft', () => {
  const serverPreset = {
    id: 'growth-balance',
    dirty: false,
    global: { led_pwm1: 20 }
  };

  const result = mergePresetLibraryPreservingDrafts([serverPreset], []);

  assert.equal(result[0], serverPreset);
});

test('keeps unsaved custom dirty presets that are not on the server yet', () => {
  const localDraft = {
    id: 'custom-1',
    dirty: true,
    global: { led_pwm1: 60 }
  };

  const result = mergePresetLibraryPreservingDrafts([], [localDraft]);

  assert.deepEqual(result, [localDraft]);
});
