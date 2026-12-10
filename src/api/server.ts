import Fastify, { FastifyInstance } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyJwt from '@fastify/jwt';
import fastifyStatic from '@fastify/static';
import path from 'path';
import fs from 'fs';
import { logger } from '../core/logger';
import { authRoutes } from './routes/auth';
import { guildRoutes } from './routes/guilds';
import { healthRoutes } from './routes/health';
import { leadsRoutes } from './routes/leads';
import { welcomeRoutes } from './routes/welcome';
import { moderationRoutes } from './routes/moderation';
import { levelsRoutes } from './routes/levels';
import { musicRoutes } from './routes/music';
import { economyRoutes } from './routes/economy';
import { ticketRoutes } from './routes/tickets';
import { tournamentRoutes } from './routes/tournaments';
import { securityRoutes } from './routes/security';
import fastifyCors from '@fastify/cors';

export const apiServer: FastifyInstance = Fastify({
  logger: false,
  bodyLimit: 50 * 1024 * 1024,
});

// Resolve correct public folder path whether running TS source or compiled JS in dist/
const publicPath = fs.existsSync(path.join(__dirname, '../../public'))
  ? path.join(__dirname, '../../public')
  : path.join(__dirname, '../public');

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

apiServer.register(fastifyCors, {
  origin: allowedOrigins,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  credentials: true,
});

apiServer.register(fastifyStatic, {
  root: publicPath,
  prefix: '/',
});

const jwtSecret = process.env.JWT_SECRET;
if (!jwtSecret) {
  logger.warn('JWT_SECRET is not set in environment. A random per-process secret will be used (sessions will not survive restart). Set JWT_SECRET in production.');
}
// Register Cookie and JWT Plugins
apiServer.register(fastifyCookie, {
  secret: jwtSecret || 'insecure-dev-only-change-me',
});
apiServer.register(fastifyJwt, {
  secret: jwtSecret || require('crypto').randomBytes(32).toString('hex'),
  cookie: {
    cookieName: 'nexus_token',
    signed: true,
  },
});

// Serve HTML Views
apiServer.get('/', async (req, reply) => {
  return reply.sendFile('index.html');
});

apiServer.get('/dashboard', async (req, reply) => {
  return reply.sendFile('dashboard.html');
});

apiServer.get('/servers', async (req, reply) => {
  return reply.sendFile('index.html');
});

// Register API Routes
apiServer.register(healthRoutes);
apiServer.register(authRoutes);
apiServer.register(guildRoutes);
apiServer.register(leadsRoutes);
apiServer.register(welcomeRoutes);
apiServer.register(moderationRoutes);
apiServer.register(levelsRoutes);
apiServer.register(musicRoutes);
apiServer.register(economyRoutes);
apiServer.register(ticketRoutes);
apiServer.register(tournamentRoutes);
apiServer.register(securityRoutes);

export async function startServer(port: number = 10000): Promise<FastifyInstance> {
  try {
    await apiServer.listen({ port, host: '0.0.0.0' });
    logger.info(`Fastify REST API server running on http://0.0.0.0:${port}`);
    return apiServer;
  } catch (err) {
    logger.error({ err }, 'Failed to start Fastify server');
    throw err;
  }
}
