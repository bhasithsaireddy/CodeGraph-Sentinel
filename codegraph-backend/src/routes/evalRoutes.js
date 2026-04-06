const express = require('express');
const {
  listEvaluationCases,
  createEvaluationCase,
  runEvaluationSuite,
  listEvaluationRuns
} = require('../services/evaluationService');
const { requireRoles } = require('../middleware/authMiddleware');
const { incrementCounter } = require('../services/metricsService');

const router = express.Router();
const canReadEval = requireRoles('admin', 'member', 'viewer');
const canRunEval = requireRoles('admin', 'member');

router.get('/cases', canReadEval, async (req, res, next) => {
  try {
    const cases = await listEvaluationCases(req.user.id);
    return res.json({
      success: true,
      cases
    });
  } catch (error) {
    return next(error);
  }
});

router.post('/cases', canRunEval, async (req, res, next) => {
  try {
    const item = await createEvaluationCase(req.user.id, req.body || {});
    incrementCounter('codegraph_eval_cases_total', {
      status: 'created'
    });
    return res.status(201).json({
      success: true,
      case: item
    });
  } catch (error) {
    incrementCounter('codegraph_eval_cases_total', {
      status: 'error'
    });
    return next(error);
  }
});

router.post('/run', canRunEval, async (req, res, next) => {
  try {
    const run = await runEvaluationSuite(req.user.id, req.body || {});
    return res.json({
      success: true,
      run
    });
  } catch (error) {
    incrementCounter('codegraph_eval_runs_total', {
      status: 'error'
    });
    return next(error);
  }
});

router.get('/runs', canReadEval, async (req, res, next) => {
  try {
    const limit = Number(req.query.limit) || 10;
    const runs = await listEvaluationRuns(req.user.id, limit);
    return res.json({
      success: true,
      runs
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
