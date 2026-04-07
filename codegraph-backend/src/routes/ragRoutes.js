const express = require('express');
const { queryRepository, queryRepositoryStream } = require('../services/ragService');
const { scopeRepoForUser } = require('../utils/repoScope');
const { requireRoles } = require('../middleware/authMiddleware');
const { incrementCounter, recordRagOutputChunk } = require('../services/metricsService');
const { translateText, validateLanguageCode } = require('../services/translationService');

const router = express.Router();
const allowRagAccess = requireRoles('admin', 'member', 'viewer');

router.post('/query', allowRagAccess, async (req, res, next) => {
  try {
    const { question, repo, languageCode = 'en-IN' } = req.body || {};
    const scopedRepo = scopeRepoForUser(repo, req.user?.id);

    if (!question || !repo) {
      return res.status(400).json({
        error: 'question and repo parameters are required'
      });
    }

    const safeLanguageCode = validateLanguageCode(languageCode, 'languageCode');
    const queryText =
      safeLanguageCode === 'en-IN'
        ? question
        : await translateText(question, safeLanguageCode, 'en-IN');

    const result = await queryRepository(queryText, scopedRepo);

    if (safeLanguageCode !== 'en-IN') {
      result.answer = await translateText(result.answer, 'en-IN', safeLanguageCode);

      if (result.confidence?.reason) {
        result.confidence.reason = await translateText(result.confidence.reason, 'en-IN', safeLanguageCode);
      }
    }

    incrementCounter('codegraph_rag_queries_total', {
      mode: 'sync',
      status: 'success'
    });
    return res.json({
      ...result,
      repo,
      question,
      languageCode: safeLanguageCode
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
  const { question, repo, languageCode = 'en-IN' } = req.body || {};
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
    repo,
    languageCode
  });

  try {
    const safeLanguageCode = validateLanguageCode(languageCode, 'languageCode');

    if (safeLanguageCode !== 'en-IN') {
      const englishQuestion = await translateText(question, safeLanguageCode, 'en-IN');
      const result = await queryRepository(englishQuestion, scopedRepo);
      result.answer = await translateText(result.answer, 'en-IN', safeLanguageCode);

      if (result.confidence?.reason) {
        result.confidence.reason = await translateText(result.confidence.reason, 'en-IN', safeLanguageCode);
      }

      incrementCounter('codegraph_rag_queries_total', {
        mode: 'stream',
        status: 'success'
      });

      if (!closed) {
        sendEvent('final', {
          ...result,
          question,
          repo,
          languageCode: safeLanguageCode
        });
      }

      if (!res.writableEnded) {
        res.end();
      }

      return;
    }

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
        repo,
        question,
        languageCode: safeLanguageCode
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
