const neo4j = require('neo4j-driver');

let driver;
let warnedAboutLocalScheme = false;

function getEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not configured in .env`);
  }
  return value;
}

function getDriver() {
  if (!driver) {
    const rawUri = getEnv('NEO4J_URI');
    const user = getEnv('NEO4J_USER');
    const password = getEnv('NEO4J_PASSWORD');
    const uri = normalizeNeo4jUri(rawUri);

    if (uri !== rawUri && !warnedAboutLocalScheme) {
      warnedAboutLocalScheme = true;
      console.warn('NEO4J_URI uses neo4j:// for localhost. Falling back to bolt:// for local single-instance mode.');
    }

    driver = neo4j.driver(uri, neo4j.auth.basic(user, password));
  }

  return driver;
}

function normalizeNeo4jUri(uri) {
  if (uri.startsWith('neo4j://localhost') || uri.startsWith('neo4j://127.0.0.1')) {
    return uri.replace(/^neo4j:\/\//, 'bolt://');
  }

  return uri;
}

function normalizePath(filePath) {
  return String(filePath || '').replace(/\\/g, '/');
}

function toNative(value) {
  if (neo4j.isInt(value)) {
    return value.toNumber();
  }

  if (Array.isArray(value)) {
    return value.map((item) => toNative(item));
  }

  if (value && typeof value === 'object') {
    if (Object.prototype.hasOwnProperty.call(value, 'properties')) {
      return toNative(value.properties);
    }

    const output = {};
    Object.entries(value).forEach(([key, nestedValue]) => {
      output[key] = toNative(nestedValue);
    });
    return output;
  }

  return value;
}

async function runWrite(query, params = {}) {
  const session = getDriver().session({ defaultAccessMode: neo4j.session.WRITE });
  try {
    return await session.run(query, params);
  } finally {
    await session.close();
  }
}

async function runRead(query, params = {}) {
  const session = getDriver().session({ defaultAccessMode: neo4j.session.READ });
  try {
    return await session.run(query, params);
  } finally {
    await session.close();
  }
}

function sanitizeLabel(entityType) {
  const normalized = String(entityType || '').replace(/[^A-Za-z]/g, '');
  const allowed = new Set(['Function', 'Class', 'Variable', 'Call', 'Module']);

  if (!allowed.has(normalized)) {
    throw new Error(`Unsupported entity type: ${entityType}`);
  }

  return normalized;
}

function buildSearchTerms(question, providedTerms = []) {
  const terms = [];

  if (Array.isArray(providedTerms)) {
    providedTerms.forEach((term) => {
      const normalized = String(term || '').toLowerCase().trim();
      if (normalized.length >= 3) {
        terms.push(normalized);
      }
    });
  }

  const questionTerms = String(question || '').toLowerCase().match(/[a-z_][a-z0-9_\.-]{2,}/g) || [];
  questionTerms.forEach((term) => {
    if (term.length >= 3) {
      terms.push(term);
    }
  });

  return [...new Set(terms)].slice(0, 30);
}

async function verifyConnection() {
  await getDriver().verifyConnectivity();
}

async function initializeGraph(repoName) {
  const repoKey = String(repoName || '').trim();
  if (!repoKey) {
    throw new Error('Repository name is required for graph initialization');
  }

  await runWrite(
    `MERGE (repo:Repository {name: $name})
     ON CREATE SET repo.createdAt = timestamp(), repo.updatedAt = timestamp()
     ON MATCH SET repo.updatedAt = timestamp()
     RETURN repo`,
    { name: repoKey }
  );
}

async function addFileNode(repoName, filePath, language) {
  const repoKey = String(repoName || '').trim();
  const normalizedPath = normalizePath(filePath);
  const options = arguments[3] || {};
  const notebookCodeCells = Number.isFinite(options.notebookCodeCells)
    ? Number(options.notebookCodeCells)
    : null;
  const notebookMarkdownCells = Number.isFinite(options.notebookMarkdownCells)
    ? Number(options.notebookMarkdownCells)
    : null;
  const notebookKernelLanguage = options.notebookKernelLanguage
    ? String(options.notebookKernelLanguage)
    : null;

  const result = await runWrite(
    `MERGE (repo:Repository {name: $repoName})
     ON CREATE SET repo.createdAt = timestamp(), repo.updatedAt = timestamp()
     ON MATCH SET repo.updatedAt = timestamp()
     MERGE (file:File {repoName: $repoName, path: $path})
     ON CREATE SET
       file.name = $name,
       file.language = $language,
       file.notebookCodeCells = $notebookCodeCells,
       file.notebookMarkdownCells = $notebookMarkdownCells,
       file.notebookKernelLanguage = $notebookKernelLanguage,
       file.createdAt = timestamp(),
       file.updatedAt = timestamp()
     ON MATCH SET
       file.language = $language,
       file.notebookCodeCells = coalesce($notebookCodeCells, file.notebookCodeCells),
       file.notebookMarkdownCells = coalesce($notebookMarkdownCells, file.notebookMarkdownCells),
       file.notebookKernelLanguage = coalesce($notebookKernelLanguage, file.notebookKernelLanguage),
       file.updatedAt = timestamp()
     MERGE (repo)-[:CONTAINS]->(file)
     RETURN file`,
    {
      repoName: repoKey,
      path: normalizedPath,
      name: normalizedPath.split('/').pop() || normalizedPath,
      language: language || 'unknown',
      notebookCodeCells,
      notebookMarkdownCells,
      notebookKernelLanguage
    }
  );

  return toNative(result.records[0]?.get('file'));
}

async function addEntityNode(repoName, filePath, entityName, entityType, lineNumber) {
  const label = sanitizeLabel(entityType);
  const query =
    `MATCH (file:File {repoName: $repoName, path: $filePath})\n` +
    `MERGE (entity:${label} {repoName: $repoName, filePath: $filePath, name: $name})\n` +
    `ON CREATE SET entity.lineNumber = $lineNumber, entity.createdAt = timestamp(), entity.updatedAt = timestamp()\n` +
    `ON MATCH SET entity.updatedAt = timestamp()\n` +
    `MERGE (file)-[:DEFINES]->(entity)\n` +
    `RETURN entity`;

  const result = await runWrite(query, {
    repoName: String(repoName || '').trim(),
    filePath: normalizePath(filePath),
    name: entityName,
    lineNumber: Number.isFinite(lineNumber) ? lineNumber : null
  });

  return toNative(result.records[0]?.get('entity'));
}

async function addImportRelationship(repoName, fromFilePath, toModule) {
  const moduleName = String(toModule || '').trim();
  if (!moduleName) {
    return null;
  }

  const result = await runWrite(
    `MATCH (file:File {repoName: $repoName, path: $filePath})
     MERGE (module:Module {repoName: $repoName, name: $moduleName})
     ON CREATE SET module.createdAt = timestamp(), module.updatedAt = timestamp()
     ON MATCH SET module.updatedAt = timestamp()
     MERGE (file)-[:IMPORTS]->(module)
     RETURN module`,
    {
      repoName: String(repoName || '').trim(),
      filePath: normalizePath(fromFilePath),
      moduleName
    }
  );

  return toNative(result.records[0]?.get('module'));
}

async function replaceFileChunks(repoName, filePath, chunks = []) {
  const repoKey = String(repoName || '').trim();
  const normalizedPath = normalizePath(filePath);

  const safeChunks = (Array.isArray(chunks) ? chunks : [])
    .map((chunk, index) => {
      const text = String(chunk?.text || '').trim().slice(0, 8000);
      if (!text) {
        return null;
      }

      return {
        chunkId: String(chunk?.chunkId || `chunk_${index + 1}`),
        chunkType: String(chunk?.chunkType || 'chunk'),
        cellIndex: Number.isFinite(chunk?.cellIndex) ? Number(chunk.cellIndex) : null,
        lineStart: Number.isFinite(chunk?.lineStart) ? Number(chunk.lineStart) : null,
        lineEnd: Number.isFinite(chunk?.lineEnd) ? Number(chunk.lineEnd) : null,
        tokenCount: Number.isFinite(chunk?.tokenCount) ? Number(chunk.tokenCount) : null,
        text
      };
    })
    .filter(Boolean)
    .slice(0, 400);

  await runWrite(
    `MATCH (f:File {repoName: $repoName, path: $filePath})
     OPTIONAL MATCH (f)-[:HAS_CHUNK]->(c:Chunk)
     DETACH DELETE c`,
    {
      repoName: repoKey,
      filePath: normalizedPath
    }
  );

  if (safeChunks.length === 0) {
    return { replaced: 0 };
  }

  const result = await runWrite(
    `MATCH (f:File {repoName: $repoName, path: $filePath})
     UNWIND $chunks AS chunk
     CREATE (c:Chunk {
       repoName: $repoName,
       filePath: $filePath,
       chunkId: chunk.chunkId,
       chunkType: chunk.chunkType,
       cellIndex: chunk.cellIndex,
       lineStart: chunk.lineStart,
       lineEnd: chunk.lineEnd,
       tokenCount: chunk.tokenCount,
       text: chunk.text,
       createdAt: timestamp(),
       updatedAt: timestamp()
     })
     MERGE (f)-[:HAS_CHUNK]->(c)
     RETURN count(c) AS chunkCount`,
    {
      repoName: repoKey,
      filePath: normalizedPath,
      chunks: safeChunks
    }
  );

  return {
    replaced: toNative(result.records[0]?.get('chunkCount')) || 0
  };
}

async function getParentDocumentContext(repoName, question, options = {}) {
  const repoKey = String(repoName || '').trim();
  if (!repoKey) {
    return [];
  }

  const terms = buildSearchTerms(question, options.terms);
  if (terms.length === 0) {
    return [];
  }

  const fileLimit = Math.max(1, Math.min(Number(options.fileLimit) || 5, 12));
  const chunkLimit = Math.max(1, Math.min(Number(options.chunkLimit) || 8, 20));

  const result = await runRead(
    `MATCH (f:File {repoName: $repoName})-[:HAS_CHUNK]->(c:Chunk)
     WITH f, c, [term IN $terms WHERE toLower(c.text) CONTAINS term] AS matchedTerms
     WHERE size(matchedTerms) > 0
     WITH f, c, matchedTerms, size(matchedTerms) AS termScore
     ORDER BY termScore DESC, c.tokenCount DESC
     WITH
       f,
       collect({
         chunkId: c.chunkId,
         chunkType: c.chunkType,
         cellIndex: c.cellIndex,
         lineStart: c.lineStart,
         lineEnd: c.lineEnd,
         tokenCount: c.tokenCount,
         termScore: termScore,
         matchedTerms: matchedTerms,
         preview: substring(c.text, 0, 500)
       }) AS allChunks,
       max(termScore) AS bestScore,
       count(c) AS matchingChunks
     RETURN
       f.path AS path,
       f.name AS name,
       f.language AS language,
       f.notebookCodeCells AS notebookCodeCells,
       f.notebookMarkdownCells AS notebookMarkdownCells,
       bestScore,
       matchingChunks,
       allChunks
     ORDER BY bestScore DESC, matchingChunks DESC, size(f.path) ASC
     LIMIT $fileLimit`,
    {
      repoName: repoKey,
      terms,
      fileLimit: neo4j.int(fileLimit)
    }
  );

  return result.records.map((record) => {
    const allChunks = toNative(record.get('allChunks')) || [];
    return {
      path: String(record.get('path') || ''),
      name: String(record.get('name') || ''),
      language: String(record.get('language') || 'unknown'),
      notebookCodeCells: toNative(record.get('notebookCodeCells')),
      notebookMarkdownCells: toNative(record.get('notebookMarkdownCells')),
      bestScore: toNative(record.get('bestScore')) || 0,
      matchingChunks: toNative(record.get('matchingChunks')) || 0,
      chunks: allChunks.slice(0, chunkLimit)
    };
  });
}

async function getEntityContext(entityName, options = {}) {
  const name = String(entityName || '').trim();
  if (!name) {
    return [];
  }

  const hops = Math.max(1, Math.min(Number(options.hops) || 2, 4));
  const repoName = options.repoName ? String(options.repoName).trim() : null;

  let query = `
    MATCH (entity)
    WHERE toLower(entity.name) = toLower($name)
  `;

  if (repoName) {
    query += `
      AND entity.repoName = $repoName
    `;
  }

  query += `
    OPTIONAL MATCH p=(entity)-[*1..${hops}]-(related)
    RETURN entity, collect(DISTINCT related)[0..50] AS relatedNodes, collect(DISTINCT p)[0..50] AS paths
    LIMIT 25
  `;

  const params = { name };
  if (repoName) {
    params.repoName = repoName;
  }

  const result = await runRead(query, params);

  return result.records.map((record) => ({
    entity: toNative(record.get('entity')),
    relatedNodes: toNative(record.get('relatedNodes')),
    paths: toNative(record.get('paths'))
  }));
}

function getDirectoryFromPath(filePath) {
  const normalized = normalizePath(filePath);
  const lastSlash = normalized.lastIndexOf('/');
  if (lastSlash < 0) {
    return '.';
  }

  return normalized.slice(0, lastSlash) || '.';
}

async function getRepositoryOverview(repoName) {
  const repoKey = String(repoName || '').trim();
  if (!repoKey) {
    return {
      repo: repoName,
      fileCount: 0,
      notebookFileCount: 0,
      notebookCodeCellsTotal: 0,
      notebookMarkdownCellsTotal: 0,
      directories: [],
      languages: [],
      topFilesByEntities: [],
      topModules: [],
      topCalls: [],
      entityCounts: []
    };
  }

  const filesResult = await runRead(
    `MATCH (f:File {repoName: $repoName})
     RETURN
       f.path AS path,
       f.language AS language,
       f.notebookCodeCells AS notebookCodeCells,
       f.notebookMarkdownCells AS notebookMarkdownCells
     LIMIT 2000`,
    { repoName: repoKey }
  );

  const fileRows = filesResult.records.map((record) => ({
    path: String(record.get('path') || ''),
    language: String(record.get('language') || 'unknown'),
    notebookCodeCells: toNative(record.get('notebookCodeCells')),
    notebookMarkdownCells: toNative(record.get('notebookMarkdownCells'))
  }));

  const directoryCounts = new Map();
  const languageCounts = new Map();

  for (const file of fileRows) {
    const directory = getDirectoryFromPath(file.path);
    directoryCounts.set(directory, (directoryCounts.get(directory) || 0) + 1);

    const language = file.language || 'unknown';
    languageCounts.set(language, (languageCounts.get(language) || 0) + 1);
  }

  const topFilesResult = await runRead(
    `MATCH (f:File {repoName: $repoName})
     OPTIONAL MATCH (f)-[:DEFINES]->(e)
     RETURN f.path AS path, f.language AS language, count(e) AS entityCount
     ORDER BY entityCount DESC, path ASC
     LIMIT 30`,
    { repoName: repoKey }
  );

  const topModulesResult = await runRead(
    `MATCH (f:File {repoName: $repoName})-[:IMPORTS]->(m:Module {repoName: $repoName})
     RETURN m.name AS module, count(*) AS usageCount
     ORDER BY usageCount DESC, module ASC
     LIMIT 20`,
    { repoName: repoKey }
  );

  const topCallsResult = await runRead(
    `MATCH (f:File {repoName: $repoName})-[:DEFINES]->(c:Call)
     RETURN c.name AS callName, count(*) AS usageCount
     ORDER BY usageCount DESC, callName ASC
     LIMIT 20`,
    { repoName: repoKey }
  );

  const entityCountsResult = await runRead(
    `MATCH (f:File {repoName: $repoName})-[:DEFINES]->(e)
     RETURN labels(e)[0] AS entityType, count(*) AS count
     ORDER BY count DESC, entityType ASC`,
    { repoName: repoKey }
  );

  const directories = [...directoryCounts.entries()]
    .map(([directory, count]) => ({ directory, count }))
    .sort((a, b) => b.count - a.count || a.directory.localeCompare(b.directory))
    .slice(0, 20);

  const languages = [...languageCounts.entries()]
    .map(([language, count]) => ({ language, count }))
    .sort((a, b) => b.count - a.count || a.language.localeCompare(b.language))
    .slice(0, 10);

  const topFilesByEntities = topFilesResult.records.map((record) => ({
    path: String(record.get('path') || ''),
    language: String(record.get('language') || 'unknown'),
    entityCount: toNative(record.get('entityCount'))
  }));

  const topModules = topModulesResult.records.map((record) => ({
    module: String(record.get('module') || ''),
    usageCount: toNative(record.get('usageCount'))
  }));

  const topCalls = topCallsResult.records.map((record) => ({
    callName: String(record.get('callName') || ''),
    usageCount: toNative(record.get('usageCount'))
  }));

  const entityCounts = entityCountsResult.records.map((record) => ({
    entityType: String(record.get('entityType') || 'Unknown'),
    count: toNative(record.get('count'))
  }));

  const notebookFileCount = fileRows.filter((file) => file.path.toLowerCase().endsWith('.ipynb')).length;
  const notebookCodeCellsTotal = fileRows.reduce((sum, file) => sum + (Number(file.notebookCodeCells) || 0), 0);
  const notebookMarkdownCellsTotal = fileRows.reduce((sum, file) => sum + (Number(file.notebookMarkdownCells) || 0), 0);

  return {
    repo: repoKey,
    fileCount: fileRows.length,
    notebookFileCount,
    notebookCodeCellsTotal,
    notebookMarkdownCellsTotal,
    directories,
    languages,
    topFilesByEntities,
    topModules,
    topCalls,
    entityCounts
  };
}

async function getFileContext(repoName, fileHint, options = {}) {
  const repoKey = String(repoName || '').trim();
  const hint = String(fileHint || '').trim();

  if (!repoKey || !hint) {
    return [];
  }

  const limit = Math.max(1, Math.min(Number(options.limit) || 5, 10));

  const filesResult = await runRead(
    `MATCH (f:File {repoName: $repoName})
     WHERE toLower(f.path) CONTAINS toLower($hint) OR toLower(f.name) CONTAINS toLower($hint)
     RETURN
       f.path AS path,
       f.name AS name,
       f.language AS language,
       f.notebookCodeCells AS notebookCodeCells,
       f.notebookMarkdownCells AS notebookMarkdownCells,
       f.notebookKernelLanguage AS notebookKernelLanguage
     ORDER BY
       CASE
         WHEN toLower(f.name) = toLower($hint) THEN 0
         WHEN toLower(f.path) ENDS WITH toLower($hint) THEN 1
         ELSE 2
       END,
       size(f.path) ASC
     LIMIT $limit`,
    {
      repoName: repoKey,
      hint,
      limit: neo4j.int(limit)
    }
  );

  const fileRows = filesResult.records.map((record) => ({
    path: String(record.get('path') || ''),
    name: String(record.get('name') || ''),
    language: String(record.get('language') || 'unknown'),
    notebookCodeCells: toNative(record.get('notebookCodeCells')),
    notebookMarkdownCells: toNative(record.get('notebookMarkdownCells')),
    notebookKernelLanguage: record.get('notebookKernelLanguage') ? String(record.get('notebookKernelLanguage')) : null
  }));

  const contexts = [];

  for (const file of fileRows) {
    const entityCountsResult = await runRead(
      `MATCH (f:File {repoName: $repoName, path: $path})-[:DEFINES]->(e)
       RETURN labels(e)[0] AS entityType, count(*) AS count
       ORDER BY count DESC, entityType ASC`,
      {
        repoName: repoKey,
        path: file.path
      }
    );

    const topEntitiesResult = await runRead(
      `MATCH (f:File {repoName: $repoName, path: $path})-[:DEFINES]->(e)
       RETURN labels(e)[0] AS entityType, e.name AS name, count(*) AS frequency
       ORDER BY frequency DESC, name ASC
       LIMIT 80`,
      {
        repoName: repoKey,
        path: file.path
      }
    );

    const importsResult = await runRead(
      `MATCH (f:File {repoName: $repoName, path: $path})-[:IMPORTS]->(m:Module {repoName: $repoName})
       RETURN m.name AS module, count(*) AS usageCount
       ORDER BY usageCount DESC, module ASC
       LIMIT 30`,
      {
        repoName: repoKey,
        path: file.path
      }
    );

    const entityCounts = entityCountsResult.records.map((record) => ({
      entityType: String(record.get('entityType') || 'Unknown'),
      count: toNative(record.get('count'))
    }));

    const topEntitiesByType = {};
    topEntitiesResult.records.forEach((record) => {
      const entityType = String(record.get('entityType') || 'Unknown');
      const name = String(record.get('name') || '');
      const frequency = toNative(record.get('frequency'));

      if (!name) {
        return;
      }

      if (!topEntitiesByType[entityType]) {
        topEntitiesByType[entityType] = [];
      }

      if (topEntitiesByType[entityType].length < 12) {
        topEntitiesByType[entityType].push({ name, frequency });
      }
    });

    const topImports = importsResult.records.map((record) => ({
      module: String(record.get('module') || ''),
      usageCount: toNative(record.get('usageCount'))
    }));

    contexts.push({
      ...file,
      entityCounts,
      topEntitiesByType,
      topImports
    });
  }

  return contexts;
}

async function clearGraph(repoName = null) {
  if (repoName) {
    await runWrite(
      `MATCH (n {repoName: $repoName})
       DETACH DELETE n`,
      { repoName: String(repoName).trim() }
    );
    return;
  }

  await runWrite('MATCH (n) DETACH DELETE n');
}

async function closeConnection() {
  if (driver) {
    await driver.close();
    driver = undefined;
  }
}

module.exports = {
  verifyConnection,
  initializeGraph,
  addFileNode,
  addEntityNode,
  addImportRelationship,
  replaceFileChunks,
  getParentDocumentContext,
  getEntityContext,
  getRepositoryOverview,
  getFileContext,
  clearGraph,
  closeConnection
};
