import mysql from 'mysql2/promise';
import { config, mysqlEnabled } from './config.js';

let pool;

export function getPool() {
  if (!mysqlEnabled) {
    return null;
  }

  if (!pool) {
    pool = mysql.createPool({
      ...config.mysql,
      waitForConnections: true,
      connectionLimit: 10,
      namedPlaceholders: true,
      dateStrings: true
    });
  }

  return pool;
}

export async function query(sql, params = {}) {
  const activePool = getPool();
  if (!activePool) {
    return null;
  }

  const [rows] = await activePool.execute(sql, params);
  return rows;
}
