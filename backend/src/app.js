import http from 'node:http';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import { Server } from 'socket.io';
import { config } from './config.js';
import { createApiRouter } from './routes.js';
import { startMqtt } from './mqtt-service.js';

const corsOrigin = (origin, callback) => {
  if (!origin || config.appDomains.includes('*') || config.appDomains.includes(origin)) {
    callback(null, true);
    return;
  }

  callback(new Error(`Origin ${origin} is not allowed`));
};

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    methods: ['GET', 'POST']
  }
});

app.use(helmet());
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(config.env === 'production' ? 'combined' : 'dev'));

app.use('/api', createApiRouter(io));
startMqtt(io);

io.on('connection', (socket) => {
  socket.emit('system:connected', { time: new Date().toISOString() });
});

app.use((req, res) => {
  res.status(404).json({ code: 404, message: '接口不存在', data: { path: req.path } });
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({
    code: 500,
    message: config.env === 'production' ? '服务器内部错误' : error.message,
    data: null
  });
});

server.listen(config.port, () => {
  console.log(`chicken-house-backend listening on ${config.port}`);
});
