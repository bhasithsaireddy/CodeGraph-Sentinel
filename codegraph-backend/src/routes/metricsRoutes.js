const express = require('express');
const { renderPrometheusMetrics, incrementCounter } = require('../services/metricsService');
const { verifyAccessToken } = require('../services/authService');

const router = express.Router();

function extractBearerToken(req) {
  const authHeader = req.headers.authorization || '';
  const [scheme, token] = authHeader.split(' ');
  if (scheme === 'Bearer' && token) {
    return token;
  }

  return null;
}

function hasMetricsToken(req) {
  const configured = String(process.env.METRICS_TOKEN || '').trim();
  if (!configured) {
    return false;
  }

  const provided = String(req.headers['x-metrics-token'] || '').trim();
  return Boolean(provided) && provided === configured;
}

function isAdminBearer(req) {
  const token = extractBearerToken(req);
  if (!token) {
    return false;
  }

  try {
    const user = verifyAccessToken(token);
    return user.role === 'admin';
  } catch {
    return false;
  }
}

router.get('/', (req, res) => {
  const allowed = hasMetricsToken(req) || isAdminBearer(req);

  if (!allowed) {
    incrementCounter('codegraph_metrics_scrapes_total', { status: 'denied' });
    return res.status(401).json({
      error: 'Unauthorized for metrics endpoint.'
    });
  }

  incrementCounter('codegraph_metrics_scrapes_total', { status: 'success' });
  const body = renderPrometheusMetrics();
  res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
  return res.status(200).send(body);
});

module.exports = router;
