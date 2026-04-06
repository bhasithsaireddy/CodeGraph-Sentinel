const { ingestRepository } = require('./ingestionService');
const { incrementCounter } = require('./metricsService');

const jobs = new Map();
const pendingJobIds = [];

let activeJobId = null;

function buildJobId() {
  return `ingest_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeNumber(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.max(min, Math.min(parsed, max));
}

function sanitizeOptions(options = {}) {
  return {
    maxFiles: sanitizeNumber(options.maxFiles, 120, 1, 400),
    maxDepth: sanitizeNumber(options.maxDepth, 6, 0, 10),
    retries: sanitizeNumber(options.retries, 1, 0, 3)
  };
}

function toPublicJob(job) {
  if (!job) {
    return null;
  }

  return {
    id: job.id,
    userId: job.userId,
    owner: job.owner,
    repo: job.repo,
    status: job.status,
    attempt: job.attempt,
    maxAttempts: job.maxAttempts,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    progress: job.progress,
    result: job.result || null,
    error: job.error || null
  };
}

function setJobProgress(job, progress) {
  job.progress = {
    ...job.progress,
    ...progress,
    repo: job.repo,
    updatedAt: new Date().toISOString()
  };
}

function findPendingJobForRepo(userId, repoKey) {
  for (const job of jobs.values()) {
    if (
      job.userId === userId &&
      job.repo === repoKey &&
      (job.status === 'queued' || job.status === 'running')
    ) {
      return job;
    }
  }

  return null;
}

async function runJob(job) {
  job.status = 'running';
  job.startedAt = new Date().toISOString();

  for (let attempt = 1; attempt <= job.maxAttempts; attempt += 1) {
    job.attempt = attempt;
    setJobProgress(job, {
      phase: 'starting',
      message: `Starting ingestion attempt ${attempt}/${job.maxAttempts}.`,
      totalFiles: 0,
      completedFiles: 0,
      processedFiles: 0,
      failedFiles: 0
    });

    try {
      const summary = await ingestRepository(job.owner, job.repo, {
        maxFiles: job.options.maxFiles,
        maxDepth: job.options.maxDepth,
        userId: job.userId,
        onProgress: (progress) => {
          setJobProgress(job, progress);
        }
      });

      job.status = 'completed';
      job.result = summary;
      job.error = null;
      job.finishedAt = new Date().toISOString();
      incrementCounter('codegraph_ingestion_jobs_total', {
        status: 'completed'
      });
      setJobProgress(job, {
        phase: 'completed',
        message: `Completed ingestion for ${job.repo}.`,
        totalFiles: summary.discoveredFiles,
        completedFiles: summary.processedFiles + summary.failedFiles,
        processedFiles: summary.processedFiles,
        failedFiles: summary.failedFiles
      });
      return;
    } catch (error) {
      job.error = error.message;

      if (attempt < job.maxAttempts) {
        setJobProgress(job, {
          phase: 'retrying',
          message: `Attempt ${attempt} failed (${error.message}). Retrying...`
        });
        continue;
      }

      job.status = 'failed';
      job.finishedAt = new Date().toISOString();
      incrementCounter('codegraph_ingestion_jobs_total', {
        status: 'failed'
      });
      setJobProgress(job, {
        phase: 'failed',
        message: `Ingestion failed after ${job.maxAttempts} attempt(s): ${error.message}`
      });
      return;
    }
  }
}

async function processQueue() {
  if (activeJobId || pendingJobIds.length === 0) {
    return;
  }

  const nextJobId = pendingJobIds.shift();
  const job = jobs.get(nextJobId);

  if (!job) {
    setImmediate(processQueue);
    return;
  }

  activeJobId = nextJobId;

  try {
    await runJob(job);
  } finally {
    activeJobId = null;
    setImmediate(processQueue);
  }
}

function enqueueIngestion(userId, owner, repo, options = {}) {
  const normalizedUserId = String(userId || '').trim();
  if (!normalizedUserId || !owner || !repo) {
    throw new Error('userId, owner and repo are required');
  }

  const repoKey = `${owner}/${repo}`;
  const existing = findPendingJobForRepo(normalizedUserId, repoKey);
  if (existing) {
    return toPublicJob(existing);
  }

  const sanitizedOptions = sanitizeOptions(options);
  const now = new Date().toISOString();
  const job = {
    id: buildJobId(),
    userId: normalizedUserId,
    owner,
    repo: repoKey,
    status: 'queued',
    attempt: 0,
    maxAttempts: sanitizedOptions.retries + 1,
    createdAt: now,
    startedAt: null,
    finishedAt: null,
    options: sanitizedOptions,
    progress: {
      phase: 'queued',
      message: 'Queued and waiting for worker slot.',
      totalFiles: 0,
      completedFiles: 0,
      processedFiles: 0,
      failedFiles: 0,
      updatedAt: now
    },
    result: null,
    error: null
  };

  jobs.set(job.id, job);
  pendingJobIds.push(job.id);
  incrementCounter('codegraph_ingestion_jobs_total', {
    status: 'queued'
  });
  setImmediate(processQueue);

  return toPublicJob(job);
}

function getIngestionJob(userId, jobId) {
  const normalizedUserId = String(userId || '').trim();
  const job = jobs.get(String(jobId || '')) || null;

  if (!job || job.userId !== normalizedUserId) {
    return null;
  }

  return toPublicJob(job);
}

function listIngestionJobs(userId, limit = 30) {
  const normalizedUserId = String(userId || '').trim();
  const size = sanitizeNumber(limit, 30, 1, 200);
  return [...jobs.values()]
    .filter((job) => job.userId === normalizedUserId)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, size)
    .map((job) => toPublicJob(job));
}

module.exports = {
  enqueueIngestion,
  getIngestionJob,
  listIngestionJobs
};
