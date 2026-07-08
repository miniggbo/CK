import mqtt from 'mqtt';
import { config } from './config.js';
import { extractDeviceIdFromTopic, saveTelemetry } from './telemetry-service.js';

const state = {
  enabled: false,
  connected: false,
  lastMessageAt: null,
  lastError: null
};

let client;
let ioRef;

export function getMqttState() {
  return { ...state };
}

export function startMqtt(io) {
  ioRef = io;
  state.enabled = true;

  const options = {
    clientId: config.mqtt.clientId,
    clean: true,
    reconnectPeriod: 3000,
    connectTimeout: 10000
  };

  if (config.mqtt.username) {
    options.username = config.mqtt.username;
  }
  if (config.mqtt.password) {
    options.password = config.mqtt.password;
  }

  client = mqtt.connect(config.mqtt.url, options);

  client.on('connect', () => {
    state.connected = true;
    state.lastError = null;
    client.subscribe(config.mqtt.telemetryTopics, { qos: 1 }, (error) => {
      if (error) {
        state.lastError = error.message;
        console.error('MQTT subscribe failed:', error);
      } else {
        console.log(`MQTT subscribed: ${config.mqtt.telemetryTopics.join(', ')}`);
      }
    });
  });

  client.on('close', () => {
    state.connected = false;
  });

  client.on('error', (error) => {
    state.lastError = error.message;
    console.error('MQTT error:', error.message);
  });

  client.on('message', async (topic, message) => {
    try {
      const parsed = JSON.parse(message.toString('utf8'));
      const topicDeviceId = extractDeviceIdFromTopic(topic);
      const telemetry = await saveTelemetry({ ...parsed, device_id: parsed.device_id || topicDeviceId }, ioRef);
      state.lastMessageAt = new Date().toISOString();
    } catch (error) {
      state.lastError = error.message;
      console.error(`MQTT message failed on ${topic}:`, error);
    }
  });
}

export function publishCommand(command) {
  if (!client || !state.connected) {
    return false;
  }

  const topic = config.mqtt.commandTopicTemplate.replace('{device_id}', command.device_id);
  client.publish(topic, JSON.stringify(command), { qos: 1 });
  return true;
}
