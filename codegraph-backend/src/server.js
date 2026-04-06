const dotenv = require('dotenv');

dotenv.config({ override: true });

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');

const authRoutes = require('./routes/authRoutes');
const githubRoutes = require('./routes/githubRoutes');
const ragRoutes = require('./routes/ragRoutes');
const evalRoutes = require('./routes/evalRoutes');
const metricsRoutes = require('./routes/metricsRoutes');
const { requireAuth } = require('./middleware/authMiddleware');
const { attachRequestContext } = require('./middleware/requestContext');
const neo4jService = require('./services/neo4jService');

const app = express();

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_GLOBAL_MAX) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests. Please try again shortly.'
  }
});

const authLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_AUTH_MAX) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many authentication attempts. Please retry later.'
  }
});

const ragLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: Number(process.env.RATE_LIMIT_RAG_MAX_PER_MIN) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'RAG query rate limit reached. Please wait and retry.'
  }
});

app.use(cors());
app.use(helmet({
  crossOriginResourcePolicy: false
}));
app.use(express.json({ limit: '2mb' }));
app.use(attachRequestContext);
app.use(globalLimiter);

app.get('/api/health', async (req, res) => {
  let neo4jStatus = 'connected';
  let neo4jMessage = null;

  try {
    await neo4jService.verifyConnection();
  } catch (error) {
    neo4jStatus = 'disconnected';
    neo4jMessage = error.message;
  }

  res.json({
    status: 'ok',
    service: 'codegraph-backend',
    requestId: req.requestId,
    neo4j: neo4jStatus,
    neo4jMessage
  });
});

app.use('/api/auth', authLimiter, authRoutes);
app.use('/api/metrics', metricsRoutes);
app.use('/api/github', requireAuth, githubRoutes);
app.use('/api/rag', requireAuth, ragLimiter, ragRoutes);
app.use('/api/eval', requireAuth, evalRoutes);

app.use((err, req, res, next) => {
  const statusCode = err.statusCode || 500;
  const payload = {
    error: err.message || 'Unexpected server error',
    requestId: req.requestId
  };

  if (process.env.NODE_ENV !== 'production' && err.stack) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
});

const PORT = Number(process.env.PORT) || 5000;
const server = app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

let shuttingDown = false;

async function shutdown(signal) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  console.log(`${signal} received. Shutting down gracefully...`);

  server.close(async () => {
    try {
      await neo4jService.closeConnection();
      process.exit(0);
    } catch (error) {
      console.error('Error during shutdown:', error.message);
      process.exit(1);
    }
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

module.exports = app;
