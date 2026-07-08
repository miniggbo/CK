import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { config } from './config.js';
import { query } from './db.js';
import { fail } from './response.js';

async function ensureUserPermissionsTable() {
  const exists = await query(
    `SELECT 1 AS ok
     FROM information_schema.TABLES
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = 'user_permissions'
     LIMIT 1`
  );

  if (exists?.length) {
    return;
  }

  await query(`
    CREATE TABLE user_permissions (
      user_id BIGINT PRIMARY KEY,
      can_view_environment_data TINYINT NOT NULL DEFAULT 1,
      can_view_history_curves TINYINT NOT NULL DEFAULT 1,
      can_view_realtime_camera TINYINT NOT NULL DEFAULT 1,
      can_use_manual_control TINYINT NOT NULL DEFAULT 1,
      can_use_presets TINYINT NOT NULL DEFAULT 1,
      can_view_alarms TINYINT NOT NULL DEFAULT 1,
      can_export_reports TINYINT NOT NULL DEFAULT 1,
      updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )
  `);
}

export function signToken(user) {
  return jwt.sign(
    {
      sub: String(user.id),
      username: user.username,
      role: user.role
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export async function hashPassword(password) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password, passwordHash) {
  return bcrypt.compare(password, passwordHash);
}

export async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;

  if (!token) {
    fail(res, 401, '未登录或 Token 缺失');
    return;
  }

  try {
    const payload = jwt.verify(token, config.jwtSecret);
    await ensureUserPermissionsTable();
    const rows = await query(
      `SELECT
         u.id,
         u.username,
         u.role,
         u.phone,
         u.email,
         u.status,
         u.created_at,
         COALESCE(up.can_view_environment_data, 1) AS can_view_environment_data,
         COALESCE(up.can_view_history_curves, 1) AS can_view_history_curves,
         COALESCE(up.can_view_realtime_camera, 1) AS can_view_realtime_camera,
         COALESCE(up.can_use_manual_control, 1) AS can_use_manual_control,
         COALESCE(up.can_use_presets, 1) AS can_use_presets,
         COALESCE(up.can_view_alarms, 1) AS can_view_alarms,
         COALESCE(up.can_export_reports, 1) AS can_export_reports
       FROM users u
       LEFT JOIN user_permissions up ON up.user_id = u.id
       WHERE u.id = :id AND u.status = 1
       LIMIT 1`,
      { id: payload.sub }
    );

    if (!rows?.[0]) {
      fail(res, 401, '用户不存在或已禁用');
      return;
    }

    req.user = {
      id: rows[0].id,
      username: rows[0].username,
      role: rows[0].role,
      phone: rows[0].phone,
      email: rows[0].email,
      status: rows[0].status,
      created_at: rows[0].created_at,
      permissions: {
        viewEnvironmentData: Boolean(rows[0].can_view_environment_data),
        viewHistoryCurves: Boolean(rows[0].can_view_history_curves),
        viewRealtimeCamera: Boolean(rows[0].can_view_realtime_camera),
        useManualControl: Boolean(rows[0].can_use_manual_control),
        usePresets: Boolean(rows[0].can_use_presets),
        viewAlarms: Boolean(rows[0].can_view_alarms),
        exportReports: Boolean(rows[0].can_export_reports)
      }
    };
    next();
  } catch (_error) {
    fail(res, 401, 'Token 无效或已过期');
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      fail(res, 403, '权限不足');
      return;
    }
    next();
  };
}
