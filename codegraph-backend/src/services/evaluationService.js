const fs = require('fs');
const path = require('path');
const { queryRepository } = require('./ragService');
const { scopeRepoForUser } = require('../utils/repoScope');
const { incrementCounter } = require('./metricsService');

const EVALUATION_DATA_PATH = path.join(__dirname, '..', 'data', 'evaluations.json');

const DEFAULT_CASES = [
  {
    id: 'arch-main-parts',
    name: 'Architecture Main Parts',
    question: 'What are the main parts of this repository and what does each part do?',
    expectedKeywords: ['architecture', 'module', 'directory', 'responsibilities']
  },
  {
    id: 'entrypoints',
    name: 'Entry Points',
    question: 'Which files are likely entry points and how does data flow from them?',
    expectedKeywords: ['entry', 'flow', 'file', 'import']
  },
  {
    id: 'dependencies',
    name: 'Dependencies and Libraries',
    question: 'What libraries are most important in this repository and where are they used?',
    expectedKeywords: ['library', 'import', 'module', 'used']
  },
  {
    id: 'notebook-pipeline',
    name: 'Notebook and Pipeline Signals',
    question: 'If notebooks exist, summarize the likely notebook workflow and model/data pipeline.',
    expectedKeywords: ['notebook', 'pipeline', 'data', 'model']
  },
  {
    id: 'unknowns',
    name: 'Coverage and Unknowns',
    question: 'What key unknowns remain due to missing context in retrieval?',
    expectedKeywords: ['unknown', 'missing', 'context']
  }
];

let storeCache = null;
let writeQueue = Promise.resolve();

function createId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function normalizeKeywords(keywords) {
  if (!Array.isArray(keywords)) {
    return [];
  }

  const normalized = keywords
    .map((item) => String(item || '').trim().toLowerCase())
    .filter((item) => item.length >= 2);

  return [...new Set(normalized)].slice(0, 12);
}

function cloneCase(caseItem) {
  return {
    id: caseItem.id,
    name: caseItem.name,
    question: caseItem.question,
    expectedKeywords: [...normalizeKeywords(caseItem.expectedKeywords)]
  };
}

function buildDefaultCases() {
  return DEFAULT_CASES.map((item) => cloneCase(item));
}

async function ensureDataFile() {
  const dir = path.dirname(EVALUATION_DATA_PATH);
  await fs.promises.mkdir(dir, { recursive: true });

  try {
    await fs.promises.access(EVALUATION_DATA_PATH, fs.constants.F_OK);
  } catch {
    await fs.promises.writeFile(EVALUATION_DATA_PATH, JSON.stringify({ users: {} }, null, 2), 'utf8');
  }
}

async function queueWriteStore() {
  writeQueue = writeQueue.then(async () => {
    await ensureDataFile();
    await fs.promises.writeFile(EVALUATION_DATA_PATH, JSON.stringify(storeCache, null, 2), 'utf8');
  });

  return writeQueue;
}

async function loadStore() {
  if (storeCache) {
    return storeCache;
  }

  await ensureDataFile();
  const raw = await fs.promises.readFile(EVALUATION_DATA_PATH, 'utf8');

  try {
    const parsed = JSON.parse(raw);
    storeCache = parsed && typeof parsed === 'object' ? parsed : { users: {} };
  } catch {
    storeCache = { users: {} };
  }

  if (!storeCache.users || typeof storeCache.users !== 'object') {
    storeCache.users = {};
    await queueWriteStore();
  }

  return storeCache;
}

async function getUserBucket(userId) {
  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId) {
    const error = new Error('userId is required.');
    error.statusCode = 400;
    throw error;
  }

  const store = await loadStore();
  if (!store.users[normalizedUserId]) {
    store.users[normalizedUserId] = {
      cases: buildDefaultCases(),
      runs: []
    };
    await queueWriteStore();
  }

  const bucket = store.users[normalizedUserId];
  if (!Array.isArray(bucket.cases)) {
    bucket.cases = buildDefaultCases();
  }

  if (!Array.isArray(bucket.runs)) {
    bucket.runs = [];
  }

  return bucket;
}

async function listEvaluationCases(userId) {
  const bucket = await getUserBucket(userId);
  return bucket.cases.map((item) => cloneCase(item));
}

async function createEvaluationCase(userId, payload = {}) {
  const name = String(payload.name || '').trim();
  const question = String(payload.question || '').trim();
  const expectedKeywords = normalizeKeywords(payload.expectedKeywords);

  if (!name) {
    const error = new Error('Case name is required.');
    error.statusCode = 400;
    throw error;
  }

  if (!question) {
    const error = new Error('Case question is required.');
    error.statusCode = 400;
    throw error;
  }

  const bucket = await getUserBucket(userId);
  const nextCase = {
    id: createId('eval_case'),
    name,
    question,
    expectedKeywords
  };

  bucket.cases.push(nextCase);
  await queueWriteStore();
  return { ...nextCase };
}

function scoreCase(answerText, expectedKeywords) {
  const answer = String(answerText || '').toLowerCase();
  const keywords = normalizeKeywords(expectedKeywords);

  if (keywords.length === 0) {
    return {
      hitRate: null,
      matchedKeywords: [],
      expectedKeywords: []
    };
  }

  const matchedKeywords = keywords.filter((keyword) => answer.includes(keyword));

  return {
    hitRate: Number((matchedKeywords.length / keywords.length).toFixed(2)),
    matchedKeywords,
    expectedKeywords: keywords
  };
}

function buildRunSummary(results) {
  const total = results.length;
  const passed = results.filter((item) => item.passed).length;
  const avgLatencyMs =
    total > 0
      ? Number((results.reduce((sum, item) => sum + item.latencyMs, 0) / total).toFixed(1))
      : 0;

  const confidenceValues = results
    .map((item) => item.confidenceScore)
    .filter((value) => Number.isFinite(value) && value > 0);
  const avgConfidence =
    confidenceValues.length > 0
      ? Number((confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length).toFixed(1))
      : 0;

  const hitRateValues = results
    .map((item) => item.keywordHitRate)
    .filter((value) => typeof value === 'number');
  const avgKeywordHitRate =
    hitRateValues.length > 0
      ? Number((hitRateValues.reduce((sum, value) => sum + value, 0) / hitRateValues.length).toFixed(2))
      : null;

  return {
    total,
    passed,
    passRate: total > 0 ? Number((passed / total).toFixed(2)) : 0,
    avgLatencyMs,
    avgConfidence,
    avgKeywordHitRate
  };
}

async function runEvaluationSuite(userId, payload = {}) {
  const repo = String(payload.repo || '').trim();
  if (!repo) {
    const error = new Error('repo is required for evaluation runs.');
    error.statusCode = 400;
    throw error;
  }

  const maxCases = Math.max(1, Math.min(Number(payload.maxCases) || 5, 25));
  const requestedCaseIds = Array.isArray(payload.caseIds)
    ? payload.caseIds.map((item) => String(item || '').trim()).filter(Boolean)
    : [];

  const bucket = await getUserBucket(userId);
  const allCases = bucket.cases;
  const selectedCases = requestedCaseIds.length > 0
    ? allCases.filter((item) => requestedCaseIds.includes(item.id)).slice(0, maxCases)
    : allCases.slice(0, maxCases);

  if (selectedCases.length === 0) {
    const error = new Error('No evaluation cases selected.');
    error.statusCode = 400;
    throw error;
  }

  const scopedRepo = scopeRepoForUser(repo, userId);
  const results = [];

  for (const evalCase of selectedCases) {
    const started = Date.now();

    try {
      const response = await queryRepository(evalCase.question, scopedRepo);
      const latencyMs = Date.now() - started;
      const score = scoreCase(response.answer, evalCase.expectedKeywords);
      const confidenceScore = Number(response.confidence?.score || 0);
      const citationCount = Array.isArray(response.citations) ? response.citations.length : 0;
      const passed =
        (typeof score.hitRate === 'number' ? score.hitRate >= 0.5 : confidenceScore >= 60) &&
        citationCount >= 1;

      results.push({
        caseId: evalCase.id,
        name: evalCase.name,
        question: evalCase.question,
        latencyMs,
        passed,
        keywordHitRate: score.hitRate,
        matchedKeywords: score.matchedKeywords,
        expectedKeywords: score.expectedKeywords,
        confidenceScore,
        confidenceLevel: response.confidence?.level || 'low',
        citationCount,
        answerPreview: String(response.answer || '').slice(0, 700)
      });
    } catch (error) {
      const latencyMs = Date.now() - started;
      results.push({
        caseId: evalCase.id,
        name: evalCase.name,
        question: evalCase.question,
        latencyMs,
        passed: false,
        keywordHitRate: 0,
        matchedKeywords: [],
        expectedKeywords: normalizeKeywords(evalCase.expectedKeywords),
        confidenceScore: 0,
        confidenceLevel: 'low',
        citationCount: 0,
        error: error.message
      });
    }
  }

  const summary = buildRunSummary(results);
  const run = {
    id: createId('eval_run'),
    userId,
    repo,
    createdAt: new Date().toISOString(),
    summary,
    results
  };

  bucket.runs.unshift(run);
  bucket.runs = bucket.runs.slice(0, 40);
  await queueWriteStore();
  incrementCounter('codegraph_eval_runs_total', { status: 'success' });

  return {
    id: run.id,
    repo: run.repo,
    createdAt: run.createdAt,
    summary: run.summary,
    results: run.results
  };
}

async function listEvaluationRuns(userId, limit = 10) {
  const size = Math.max(1, Math.min(Number(limit) || 10, 40));
  const bucket = await getUserBucket(userId);
  const runs = bucket.runs;

  return runs.slice(0, size).map((item) => ({
    id: item.id,
    repo: item.repo,
    createdAt: item.createdAt,
    summary: item.summary,
    results: item.results
  }));
}

module.exports = {
  listEvaluationCases,
  createEvaluationCase,
  runEvaluationSuite,
  listEvaluationRuns
};
