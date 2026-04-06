const express = require('express');
const { fetchRepoInfo, fetchRepoFiles } = require('../services/githubService');
const { ingestRepository } = require('../services/ingestionService');
const {
  enqueueIngestion,
  getIngestionJob,
  listIngestionJobs
} = require('../services/ingestionQueueService');
const { requireRoles } = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/fetch-repo', requireRoles('admin', 'member', 'viewer'), async (req, res, next) => {
  try {
    const { owner, repo, maxFiles } = req.body || {};

    if (!owner || !repo) {
      return res.status(400).json({
        error: 'owner and repo parameters are required'
      });
    }

    const [repoInfo, files] = await Promise.all([
      fetchRepoInfo(owner, repo),
      fetchRepoFiles(owner, repo, {
        maxFiles: Number(maxFiles) || 100,
        maxDepth: 4
      })
    ]);

    return res.json({
      success: true,
      repo: {
        fullName: repoInfo.full_name,
        name: repoInfo.name,
        description: repoInfo.description,
        language: repoInfo.language,
        stars: repoInfo.stargazers_count,
        forks: repoInfo.forks_count,
        defaultBranch: repoInfo.default_branch
      },
      files: files.map((file) => ({
        name: file.name,
        path: file.path,
        size: file.size
      })),
      fileCount: files.length
    });
  } catch (error) {
    next(error);
  }
});

router.post('/ingest-repo', requireRoles('admin', 'member'), async (req, res, next) => {
  try {
    const { owner, repo, maxFiles, maxDepth } = req.body || {};
    const userId = req.user?.id;

    if (!owner || !repo) {
      return res.status(400).json({
        error: 'owner and repo parameters are required'
      });
    }

    const summary = await ingestRepository(owner, repo, {
      maxFiles,
      maxDepth,
      userId
    });

    return res.json({
      success: true,
      summary
    });
  } catch (error) {
    next(error);
  }
});

router.post('/ingest-repo-queued', requireRoles('admin', 'member'), async (req, res, next) => {
  try {
    const { owner, repo, maxFiles, maxDepth, retries } = req.body || {};
    const userId = req.user?.id;

    if (!owner || !repo) {
      return res.status(400).json({
        error: 'owner and repo parameters are required'
      });
    }

    const job = enqueueIngestion(userId, owner, repo, {
      maxFiles,
      maxDepth,
      retries
    });

    return res.status(202).json({
      success: true,
      job
    });
  } catch (error) {
    next(error);
  }
});

router.get('/ingest-status/:jobId', requireRoles('admin', 'member', 'viewer'), async (req, res, next) => {
  try {
    const { jobId } = req.params;
    const userId = req.user?.id;
    const job = getIngestionJob(userId, jobId);

    if (!job) {
      return res.status(404).json({
        error: `No ingestion job found for id ${jobId}`
      });
    }

    return res.json({
      success: true,
      job
    });
  } catch (error) {
    next(error);
  }
});

router.get('/ingest-jobs', requireRoles('admin', 'member', 'viewer'), async (req, res, next) => {
  try {
    const limit = Number(req.query.limit) || 30;
    const userId = req.user?.id;
    const jobs = listIngestionJobs(userId, limit);

    return res.json({
      success: true,
      jobs
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
