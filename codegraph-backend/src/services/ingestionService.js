const { fetchRepoFiles, fetchFileContent } = require('./githubService');
const { extractEntities, inferLanguage } = require('./simpleCodeParser');
const neo4jService = require('./neo4jService');

function buildRepoKey(owner, repo) {
  return `${owner}/${repo}`;
}

function buildScopedRepoKey(owner, repo, userId) {
  const base = buildRepoKey(owner, repo);
  const normalizedUserId = String(userId || '').trim();

  if (!normalizedUserId) {
    return base;
  }

  return `u:${normalizedUserId}:${base}`;
}

function sanitizeNumber(value, fallback, min, max) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.max(min, Math.min(parsed, max));
}

function buildImportModule(importEntity) {
  if (importEntity && importEntity.module) {
    return importEntity.module;
  }
  return null;
}

function emitProgress(callback, payload) {
  if (typeof callback !== 'function') {
    return;
  }

  try {
    callback(payload);
  } catch {
    // Progress callbacks should never break ingestion.
  }
}

async function ingestRepository(owner, repo, options = {}) {
  if (!owner || !repo) {
    throw new Error('owner and repo are required');
  }

  const repoKey = buildScopedRepoKey(owner, repo, options.userId);
  const maxFiles = sanitizeNumber(options.maxFiles, 50, 1, 300);
  const maxDepth = sanitizeNumber(options.maxDepth, 4, 0, 10);
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;

  await neo4jService.initializeGraph(repoKey);

  const files = await fetchRepoFiles(owner, repo, {
    maxFiles,
    maxDepth
  });

  const summary = {
    repo: repoKey,
    maxFiles,
    discoveredFiles: files.length,
    processedFiles: 0,
    failedFiles: 0,
    notebookFiles: 0,
    notebookCodeCells: 0,
    notebookMarkdownCells: 0,
    entities: {
      functions: 0,
      classes: 0,
      variables: 0,
      calls: 0,
      imports: 0
    },
    errors: []
  };

  emitProgress(onProgress, {
    repo: repoKey,
    phase: 'discover',
    message: `Discovered ${files.length} files for ingestion.`,
    totalFiles: files.length,
    discoveredFiles: files.length,
    processedFiles: 0,
    failedFiles: 0,
    completedFiles: 0
  });

  for (const [index, file] of files.entries()) {
    try {
      const content = await fetchFileContent(owner, repo, file.path);

      if (!content || content.includes('\u0000')) {
        throw new Error('Skipped binary or empty content');
      }

      const parsed = extractEntities(content, file.path);
      const language = parsed.language || inferLanguage(file.path);

      await neo4jService.addFileNode(repoKey, file.path, language, {
        notebookCodeCells: parsed?.notebook?.codeCells ?? null,
        notebookMarkdownCells: parsed?.notebook?.markdownCells ?? null,
        notebookKernelLanguage: parsed?.notebook?.language ?? null
      });

      const notebookChunks = parsed?.notebook?.codeCellDetails || [];
      await neo4jService.replaceFileChunks(repoKey, file.path, notebookChunks);

      if (parsed.notebook) {
        summary.notebookFiles += 1;
        summary.notebookCodeCells += Number(parsed.notebook.codeCells) || 0;
        summary.notebookMarkdownCells += Number(parsed.notebook.markdownCells) || 0;
      }

      for (const func of parsed.entities.functions) {
        await neo4jService.addEntityNode(repoKey, file.path, func.name, 'Function', func.line);
      }

      for (const cls of parsed.entities.classes) {
        await neo4jService.addEntityNode(repoKey, file.path, cls.name, 'Class', cls.line);
      }

      for (const variable of parsed.entities.variables) {
        await neo4jService.addEntityNode(repoKey, file.path, variable.name, 'Variable', variable.line);
      }

      const uniqueCalls = new Set();
      for (const call of parsed.entities.calls.slice(0, 250)) {
        const normalizedName = String(call.name || '').trim();
        if (!normalizedName) {
          continue;
        }

        const key = `${normalizedName}:${call.line}`;
        if (uniqueCalls.has(key)) {
          continue;
        }

        uniqueCalls.add(key);
        await neo4jService.addEntityNode(repoKey, file.path, normalizedName, 'Call', call.line);
      }

      for (const imp of parsed.entities.imports) {
        const moduleName = buildImportModule(imp);
        if (moduleName) {
          await neo4jService.addImportRelationship(repoKey, file.path, moduleName);
        }
      }

      summary.entities.functions += parsed.entities.functions.length;
      summary.entities.classes += parsed.entities.classes.length;
      summary.entities.variables += parsed.entities.variables.length;
      summary.entities.calls += uniqueCalls.size;
      summary.entities.imports += parsed.entities.imports.length;
      summary.processedFiles += 1;
    } catch (error) {
      summary.failedFiles += 1;
      summary.errors.push({
        file: file.path,
        message: error.message
      });
    }

    const completedFiles = summary.processedFiles + summary.failedFiles;
    if (completedFiles === 1 || completedFiles === files.length || completedFiles % 5 === 0) {
      emitProgress(onProgress, {
        repo: repoKey,
        phase: 'processing',
        message: `Processed ${completedFiles}/${files.length} files.`,
        totalFiles: files.length,
        discoveredFiles: summary.discoveredFiles,
        processedFiles: summary.processedFiles,
        failedFiles: summary.failedFiles,
        completedFiles,
        currentFile: file.path,
        index: index + 1
      });
    }
  }

  emitProgress(onProgress, {
    repo: repoKey,
    phase: 'completed',
    message: `Ingestion completed (${summary.processedFiles} succeeded, ${summary.failedFiles} failed).`,
    totalFiles: summary.discoveredFiles,
    discoveredFiles: summary.discoveredFiles,
    processedFiles: summary.processedFiles,
    failedFiles: summary.failedFiles,
    completedFiles: summary.processedFiles + summary.failedFiles
  });

  return summary;
}

module.exports = {
  ingestRepository
};
