# 智能鸡舍环境监测与控制系统

本仓库用于管理智能鸡舍项目的软件端、部署配置、数据库脚本和项目文档。

## 目录结构

- `data/`：原始项目资料，包括策划书、接线表、工程描述和 CubeMX 配置文档。
- `docs/`：整理后的开发文档、接口文档、部署文档和说明文档。
- `frontend/`：Vue 前端项目目录。
- `backend/`：Node.js 后端项目目录。
- `database/`：MySQL 建表 SQL、初始化数据和迁移脚本。
- `deploy/`：阿里云服务器、Nginx、PM2、环境变量等部署配置。
- `firmware/`：STM32 和 ESP32-S3 固件、版本说明和 OTA 文件。
- `tools/`：辅助脚本。

## 推荐开发顺序

1. 完成 `database/schema.sql` 表结构。
2. 搭建 `backend/` Node.js API、MQTT 和 WebSocket 服务。
3. 搭建 `frontend/` Vue 管理后台。
4. 整理 `deploy/` 并部署到阿里云服务器。
5. 绑定自有域名，配置 HTTPS。
