import dotenv from 'dotenv';

dotenv.config();

export const config = {
  env: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  jwtSecret: process.env.JWT_SECRET || '',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  appDomains: (process.env.APP_DOMAIN || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  mysql: {
    host: process.env.MYSQL_HOST || '127.0.0.1',
    port: Number(process.env.MYSQL_PORT || 3306),
    database: process.env.MYSQL_DATABASE || 'chicken_house_iot',
    user: process.env.MYSQL_USER || '',
    password: process.env.MYSQL_PASSWORD || ''
  },
  mqtt: {
    url: process.env.MQTT_URL || 'mqtt://127.0.0.1:1883',
    username: process.env.MQTT_USERNAME || '',
    password: process.env.MQTT_PASSWORD || '',
    clientId: process.env.MQTT_CLIENT_ID || `chicken-house-backend-${process.pid}`,
    telemetryTopics: (process.env.MQTT_TELEMETRY_TOPIC || 'chicken_house/+/data,chicken-house/+/telemetry')
      .split(',')
      .map((topic) => topic.trim())
      .filter(Boolean),
    commandTopicTemplate: process.env.MQTT_COMMAND_TOPIC_TEMPLATE || 'chicken_house/{device_id}/cmd'
  }
};

export const mysqlEnabled = Boolean(config.mysql.user && config.mysql.password);
