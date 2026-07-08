import test from 'node:test';
import assert from 'node:assert/strict';

import { buildTfCard, readTelemetryField } from '../src/device-storage-status.js';

test('readTelemetryField reads direct and raw telemetry values', () => {
  assert.equal(readTelemetryField({ tf_ready: 1 }, 'tf_ready'), 1);
  assert.equal(readTelemetryField({ raw_json: { tf_ready: 1 } }, 'tf_ready'), 1);
  assert.equal(readTelemetryField({ raw_json: '{"tf_ready":1}' }, 'tf_ready'), 1);
});

test('buildTfCard shows ready when TF card telemetry reports ready', () => {
  const card = buildTfCard({ raw_json: { tf_ready: 1, tf_count: 12, tf_errors: 0 } });

  assert.equal(card.value, '就绪 · 12条');
  assert.equal(card.tone, 'ok');
});

test('buildTfCard does not mark missing telemetry as offline', () => {
  const card = buildTfCard({});

  assert.equal(card.value, '--');
  assert.equal(card.tone, 'info');
});

test('buildTfCard warns when TF card reports errors', () => {
  const card = buildTfCard({ tf_ready: 1, tf_count: 5, tf_errors: 2 });

  assert.equal(card.value, '就绪 · 5条');
  assert.equal(card.tone, 'warn');
});
