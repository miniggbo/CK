import test from 'node:test';
import assert from 'node:assert/strict';

import { getRuntimeSystemDefaults } from '../src/routes.js';
import { config } from '../src/config.js';

test('system settings defaults use the active MQTT runtime config', () => {
  const defaults = getRuntimeSystemDefaults();

  assert.equal(defaults.mqttServer, config.mqtt.url);
  assert.notEqual(defaults.mqttServer, 'mqtt://broker.emqx.io:1883');
});
