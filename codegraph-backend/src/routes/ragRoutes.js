const express = require('express');
const { queryRepository, queryRepositoryStream } = require('../services/ragService');
const { scopeRepoForUser } = require('../utils/repoScope');
const { requireRoles } = require('../middleware/authMiddleware');
const { incrementCounter, recordRagOutputChunk } = require('../services/metricsService');

const router = express.Router();
const allowRagAccess = requireRoles('admin', 'member', 'viewer');

router.post('/query', allowRagAccess, async (req, res, next) => {
  try {
    const { question, repo } = req.body || {};
    const scopedRepo = scopeRepoForUser(repo, req.user?.id);

    if (!question || !repo) {
      return res.status(400).json({
        error: 'question and repo parameters are required'
      });
    }

    const result = await queryRepository(question, scopedRepo);
    incrementCounter('codegraph_rag_queries_total', {
      mode: 'sync',
      status: 'success'
    });
    return res.json({
      ...result,
      repo
    });
  } catch (error) {
    incrementCounter('codegraph_rag_queries_total', {
      mode: 'sync',
      status: 'error'
    });
    next(error);
  }
});

router.post('/query-stream', allowRagAccess, async (req, res) => {
  const { question, repo } = req.body || {};
  const scopedRepo = scopeRepoForUser(repo, req.user?.id);

  if (!question || !repo) {
    return res.status(400).json({
      error: 'question and repo parameters are required'
    });
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let closed = false;
  req.on('close', () => {
    closed = true;
  });

  function sendEvent(event, payload) {
    if (closed || res.writableEnded) {
      return;
    }

    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  }

  sendEvent('meta', {
    status: 'started',
    repo
  });

  try {
    const result = await queryRepositoryStream(question, scopedRepo, {
      onMeta: (meta) => {
        sendEvent('meta', meta);
      },
      onToken: (token) => {
        if (closed) {
          return;
        }

        recordRagOutputChunk(process.env.GROQ_MODEL || 'groq-default', token);

        sendEvent('token', { token });
      }
    });

    incrementCounter('codegraph_rag_queries_total', {
      mode: 'stream',
      status: 'success'
    });

    if (!closed) {
      sendEvent('final', {
        ...result,
        repo
      });
    }

    if (!res.writableEnded) {
      res.end();
    }
  } catch (error) {
    incrementCounter('codegraph_rag_queries_total', {
      mode: 'stream',
      status: 'error'
    });

    if (!closed) {
      sendEvent('error', {
        error: error.message || 'Unexpected streaming error'
      });
    }

    if (!res.writableEnded) {
      res.end();
    }
  }
});

module.exports = router;
