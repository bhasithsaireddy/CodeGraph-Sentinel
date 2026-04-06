const Groq = require('groq-sdk');
const path = require('path');
const neo4jService = require('./neo4jService');
const { fetchRepoFiles } = require('./githubService');
const { ingestRepository } = require('./ingestionService');

const MODEL_NAME = process.env.GROQ_MODEL || 'llama-3.3-70b-versatile';
const MIN_ARCH_CONTEXT_FILES = Number(process.env.RAG_MIN_ARCH_FILES) || 120;
const AUTO_INGEST_ON_QUERY = process.env.AUTO_INGEST_ON_QUERY !== 'false';
const RERANK_MAX_BLOCKS = Math.max(4, Math.min(Number(process.env.RAG_RERANK_MAX_BLOCKS) || 12, 24));
const PARENT_FILE_LIMIT = Math.max(2, Math.min(Number(process.env.RAG_PARENT_FILE_LIMIT) || 5, 12));
const PARENT_CHUNK_LIMIT = Math.max(2, Math.min(Number(process.env.RAG_PARENT_CHUNK_LIMIT) || 6, 16));
const STOP_WORDS = new Set([
  'what', 'which', 'where', 'when', 'this', 'that', 'with', 'from',
  'about', 'there', 'their', 'have', 'does', 'into', 'your', 'repo',
  'repository', 'main', 'show', 'list', 'find', 'explain', 'tell'
]);

const ARCHITECTURE_HINTS = [
  'architecture',
  'layer',
  'main parts',
  'structure',
  'organized',
  'organisation',
  'components',
  'modules',
  'overview',
  'breakdown'
];

function getGroqClient() {
  const apiKey = process.env.GROQ_API_KEY;

  if (!apiKey) {
    const error = new Error('GROQ_API_KEY is missing in .env');
    error.statusCode = 500;
    throw error;
  }

  if (!apiKey.startsWith('gsk_')) {
    const error = new Error('GROQ_API_KEY appears invalid. Expected a key starting with gsk_.');
    error.statusCode = 400;
    throw error;
  }

  return new Groq({ apiKey });
}

function extractEntitiesFromQuestion(question) {
  const words = String(question || '').match(/[A-Za-z_][A-Za-z0-9_]{2,}/g) || [];
  const unique = [];

  for (const word of words) {
    const lower = word.toLowerCase();
    if (!STOP_WORDS.has(lower) && !unique.includes(word)) {
      unique.push(word);
    }
  }

  return unique.slice(0, 8);
}

function formatContext(entity, records) {
  const preview = records.slice(0, 3).map((record) => ({
    entity: record.entity,
    relatedNodes: (record.relatedNodes || []).slice(0, 10)
  }));

  return `Entity: ${entity}\n${JSON.stringify(preview, null, 2)}`;
}

function extractFileHints(question) {
  const hints = [];
  const text = String(question || '');

  const explicitPathMatches = text.match(/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+/g) || [];
  explicitPathMatches.forEach((match) => {
    const candidate = match.trim();
    const looksLikeFilePath = /\.[A-Za-z0-9]+$/.test(candidate) || candidate.split('/').length >= 3;
    if (looksLikeFilePath) {
      hints.push(candidate);
    }
  });

  const filePhraseMatches = [...text.matchAll(/([A-Za-z0-9_.-]+(?:\.[A-Za-z0-9]+)?)\s+file/gi)];
  filePhraseMatches.forEach((match) => {
    if (match[1]) {
      hints.push(match[1].trim());
    }
  });

  const notebookMatches = text.match(/[A-Za-z0-9_.-]+\.ipynb/gi) || [];
  notebookMatches.forEach((match) => hints.push(match.trim()));

  const normalized = hints
    .map((hint) => hint.replace(/^['\"]|['\"]$/g, ''))
    .filter((hint) => hint.length >= 3);

  return [...new Set(normalized)].slice(0, 6);
}

function formatFileContext(fileContext) {
  const lines = [];
  lines.push(`File focus: ${fileContext.path}`);
  lines.push(`- Language: ${fileContext.language}`);

  if (fileContext.notebookCodeCells !== null || fileContext.notebookMarkdownCells !== null) {
    lines.push(`- Notebook cells: code=${fileContext.notebookCodeCells || 0}, markdown=${fileContext.notebookMarkdownCells || 0}`);
  }

  if (fileContext.entityCounts.length > 0) {
    lines.push('- Entity counts in this file:');
    fileContext.entityCounts.forEach((item) => {
      lines.push(`  - ${item.entityType}: ${item.count}`);
    });
  }

  if (fileContext.topImports.length > 0) {
    lines.push('- Top imports in this file:');
    fileContext.topImports.slice(0, 12).forEach((item) => {
      lines.push(`  - ${item.module}: ${item.usageCount}`);
    });
  }

  const preferredEntityOrder = ['Function', 'Class', 'Variable', 'Call'];
  preferredEntityOrder.forEach((entityType) => {
    const entities = fileContext.topEntitiesByType[entityType] || [];
    if (entities.length > 0) {
      lines.push(`- Top ${entityType.toLowerCase()} entities:`);
      entities.slice(0, 12).forEach((item) => {
        lines.push(`  - ${item.name} (${item.frequency})`);
      });
    }
  });

  return lines.join('\n');
}

function formatParentDocumentContext(parentContext) {
  const lines = [];
  lines.push(`Parent document match: ${parentContext.path}`);
  lines.push(`- Language: ${parentContext.language}`);
  lines.push(`- Matching chunks: ${parentContext.matchingChunks}`);
  lines.push(`- Best chunk match score: ${parentContext.bestScore}`);

  if (parentContext.notebookCodeCells !== null || parentContext.notebookMarkdownCells !== null) {
    lines.push(`- Notebook cells: code=${parentContext.notebookCodeCells || 0}, markdown=${parentContext.notebookMarkdownCells || 0}`);
  }

  if (parentContext.chunks.length > 0) {
    lines.push('- Top matched notebook/code chunks:');
    parentContext.chunks.forEach((chunk) => {
      const labelParts = [];
      if (chunk.cellIndex !== null && chunk.cellIndex !== undefined) {
        labelParts.push(`cell ${chunk.cellIndex}`);
      }

      if (chunk.lineStart !== null && chunk.lineEnd !== null) {
        labelParts.push(`lines ${chunk.lineStart}-${chunk.lineEnd}`);
      }

      const matchedTerms = Array.isArray(chunk.matchedTerms) ? chunk.matchedTerms.join(', ') : '';
      const label = labelParts.length > 0 ? labelParts.join(', ') : chunk.chunkId || 'chunk';
      lines.push(`  - ${label} (matched: ${matchedTerms || 'n/a'})`);
      lines.push(`    ${String(chunk.preview || '').replace(/\s+/g, ' ').trim()}`);
    });
  }

  return lines.join('\n');
}

function buildRerankTerms(question, entities, fileHints) {
  const terms = [];

  const questionTerms = String(question || '').toLowerCase().match(/[a-z_][a-z0-9_\.-]{2,}/g) || [];
  questionTerms.forEach((term) => {
    if (!STOP_WORDS.has(term) && term.length >= 3) {
      terms.push(term);
    }
  });

  entities.forEach((entity) => {
    const normalized = String(entity || '').toLowerCase().trim();
    if (normalized.length >= 3) {
      terms.push(normalized);
    }
  });

  fileHints.forEach((hint) => {
    const normalized = String(hint || '').toLowerCase().trim();
    if (normalized.length >= 3) {
      terms.push(normalized);
      normalized.split(/[\/.\-_]+/).forEach((part) => {
        if (part.length >= 3) {
          terms.push(part);
        }
      });
    }
  });

  return [...new Set(terms)].slice(0, 30);
}

function rerankContextBlocks(question, contextBlocks, options = {}) {
  const terms = buildRerankTerms(question, options.entities || [], options.fileHints || []);
  const fileHints = (options.fileHints || []).map((hint) => String(hint || '').toLowerCase());
  const maxBlocks = Math.max(1, Math.min(Number(options.maxBlocks) || RERANK_MAX_BLOCKS, 30));

  const ranked = contextBlocks.map((block) => {
    const text = String(block.text || '');
    const lower = text.toLowerCase();
    let score = Number(block.baseScore) || 0;
    let matchedTerms = 0;

    terms.forEach((term) => {
      if (lower.includes(term)) {
        matchedTerms += 1;
      }
    });

    score += matchedTerms * 1.35;

    if (block.kind === 'file') {
      score += 2.5;
    }

    if (block.kind === 'parent') {
      score += 1.8;
    }

    if (block.kind === 'entity') {
      score += 1.2;
    }

    if (fileHints.some((hint) => lower.includes(hint))) {
      score += 5;
    }

    if (isArchitectureQuestion(question) && (block.kind === 'parent' || block.kind === 'file')) {
      score += 1.2;
    }

    return {
      ...block,
      score,
      matchedTerms
    };
  });

  return ranked
    .sort((a, b) => b.score - a.score || b.matchedTerms - a.matchedTerms || a.kind.localeCompare(b.kind))
    .slice(0, maxBlocks);
}

function formatRepositoryOverview(overview) {
  const lines = [];

  lines.push(`Repository summary for ${overview.repo}:`);
  lines.push(`- Ingested files: ${overview.fileCount}`);
  lines.push(`- Notebook files: ${overview.notebookFileCount || 0}`);
  lines.push(`- Notebook code cells: ${overview.notebookCodeCellsTotal || 0}`);
  lines.push(`- Notebook markdown cells: ${overview.notebookMarkdownCellsTotal || 0}`);

  if (overview.languages.length > 0) {
    lines.push('- Top languages by file count:');
    overview.languages.slice(0, 5).forEach((item) => {
      lines.push(`  - ${item.language}: ${item.count}`);
    });
  }

  if (overview.directories.length > 0) {
    lines.push('- Top directories by file count:');
    overview.directories.slice(0, 8).forEach((item) => {
      lines.push(`  - ${item.directory}: ${item.count}`);
    });
  }

  if (overview.entityCounts.length > 0) {
    lines.push('- Extracted entities:');
    overview.entityCounts.slice(0, 8).forEach((item) => {
      lines.push(`  - ${item.entityType}: ${item.count}`);
    });
  }

  if (overview.topFilesByEntities.length > 0) {
    lines.push('- Top files by number of extracted entities:');
    overview.topFilesByEntities.slice(0, 10).forEach((item) => {
      lines.push(`  - ${item.path} (${item.language}, entities=${item.entityCount})`);
    });
  }

  if (overview.topModules.length > 0) {
    lines.push('- Most imported modules:');
    overview.topModules.slice(0, 10).forEach((item) => {
      lines.push(`  - ${item.module}: ${item.usageCount}`);
    });
  }

  if (overview.topCalls && overview.topCalls.length > 0) {
    lines.push('- Most frequent call patterns:');
    overview.topCalls.slice(0, 12).forEach((item) => {
      lines.push(`  - ${item.callName}: ${item.usageCount}`);
    });
  }

  return lines.join('\n');
}

function formatGitHubSnapshot(snapshot) {
  if (!snapshot) {
    return null;
  }

  const lines = [];
  lines.push(`GitHub tree snapshot (${snapshot.sampledFiles} sampled repository files):`);

  if (snapshot.topDirectories.length > 0) {
    lines.push('- Top directories in sampled files:');
    snapshot.topDirectories.slice(0, 10).forEach((item) => {
      lines.push(`  - ${item.directory}: ${item.count}`);
    });
  }

  if (snapshot.topExtensions.length > 0) {
    lines.push('- Top file extensions in sampled files:');
    snapshot.topExtensions.slice(0, 8).forEach((item) => {
      lines.push(`  - ${item.extension}: ${item.count}`);
    });
  }

  if (snapshot.sampleFiles.length > 0) {
    lines.push('- Sample files:');
    snapshot.sampleFiles.slice(0, 12).forEach((filePath) => {
      lines.push(`  - ${filePath}`);
    });
  }

  return lines.join('\n');
}

function buildGraphContext(overview, githubSnapshot, enrichmentNotes, rankedBlocks = []) {
  const sections = [formatRepositoryOverview(overview)];

  const githubSection = formatGitHubSnapshot(githubSnapshot);
  if (githubSection) {
    sections.push(githubSection);
  }

  if (enrichmentNotes.length > 0) {
    sections.push(`Context enrichment notes:\n- ${enrichmentNotes.join('\n- ')}`);
  }

  if (rankedBlocks.length > 0) {
    sections.push('Ranked retrieval context (highest relevance first):');
    sections.push(
      rankedBlocks
        .map((block, index) => {
          const score = Number(block.score || 0).toFixed(2);
          return `[${index + 1}] ${block.title} | kind=${block.kind} | score=${score}\n${block.text}`;
        })
        .join('\n\n')
    );
  } else {
    sections.push('Ranked retrieval context: no relevant retrieval blocks found.');
  }

  return sections.join('\n\n');
}

function parseRepoName(repoName) {
  const raw = String(repoName || '').trim();
  if (!raw) {
    return null;
  }

  if (/^https?:\/\//i.test(raw)) {
    const match = raw.match(/github\.com\/([^\/]+)\/([^\/\?#]+)/i);
    if (!match) {
      return null;
    }

    return {
      owner: match[1],
      repo: match[2].replace(/\.git$/i, ''),
      fullName: `${match[1]}/${match[2].replace(/\.git$/i, '')}`
    };
  }

  const parts = raw.split('/').filter(Boolean);
  if (parts.length !== 2) {
    return null;
  }

  return {
    owner: parts[0],
    repo: parts[1],
    fullName: `${parts[0]}/${parts[1]}`
  };
}

function isArchitectureQuestion(question) {
  const lower = String(question || '').toLowerCase();
  return ARCHITECTURE_HINTS.some((hint) => lower.includes(hint));
}

function getDirectory(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/');
  const slashIndex = normalized.lastIndexOf('/');
  if (slashIndex < 0) {
    return '.';
  }

  return normalized.slice(0, slashIndex) || '.';
}

async function buildGitHubTreeSnapshot(owner, repo) {
  const files = await fetchRepoFiles(owner, repo, {
    maxFiles: 400,
    maxDepth: 6,
    includeArchitectureFiles: true
  });

  const directoryCounts = new Map();
  const extensionCounts = new Map();

  files.forEach((file) => {
    const directory = getDirectory(file.path);
    directoryCounts.set(directory, (directoryCounts.get(directory) || 0) + 1);

    const extension = path.extname(file.path || '').toLowerCase() || 'no_ext';
    extensionCounts.set(extension, (extensionCounts.get(extension) || 0) + 1);
  });

  const topDirectories = [...directoryCounts.entries()]
    .map(([directory, count]) => ({ directory, count }))
    .sort((a, b) => b.count - a.count || a.directory.localeCompare(b.directory))
    .slice(0, 20);

  const topExtensions = [...extensionCounts.entries()]
    .map(([extension, count]) => ({ extension, count }))
    .sort((a, b) => b.count - a.count || a.extension.localeCompare(b.extension))
    .slice(0, 12);

  return {
    sampledFiles: files.length,
    topDirectories,
    topExtensions,
    sampleFiles: files.map((file) => file.path).slice(0, 20)
  };
}

async function enrichContext(repoName, question, overview) {
  const notes = [];
  const parsed = parseRepoName(repoName);

  if (!parsed) {
    return {
      overview,
      githubSnapshot: null,
      notes
    };
  }

  let nextOverview = overview;
  const architectureQuery = isArchitectureQuestion(question);
  const lowCoverage = nextOverview.fileCount < MIN_ARCH_CONTEXT_FILES;

  if (AUTO_INGEST_ON_QUERY && (architectureQuery || lowCoverage)) {
    try {
      const summary = await ingestRepository(parsed.owner, parsed.repo, {
        maxFiles: Math.max(MIN_ARCH_CONTEXT_FILES, 160),
        maxDepth: 6
      });

      if (summary.discoveredFiles === 0) {
        notes.push('Auto-ingestion found no parser-supported code files in this repository.');
      } else {
        notes.push(`Auto-ingestion processed ${summary.processedFiles} files (failed: ${summary.failedFiles}).`);
      }

      nextOverview = await neo4jService.getRepositoryOverview(parsed.fullName);
    } catch (error) {
      notes.push(`Auto-ingestion was skipped due to error: ${error.message}`);
    }
  }

  let githubSnapshot = null;
  if (architectureQuery || nextOverview.fileCount < 40) {
    try {
      githubSnapshot = await buildGitHubTreeSnapshot(parsed.owner, parsed.repo);
      notes.push(`GitHub structure snapshot collected from ${githubSnapshot.sampledFiles} files.`);
    } catch (error) {
      notes.push(`GitHub snapshot unavailable: ${error.message}`);
    }
  }

  return {
    overview: nextOverview,
    githubSnapshot,
    notes
  };
}

function buildPromptMessages(repoName, question, graphContext) {
  return [
    {
      role: 'system',
      content: [
        'You are a senior software engineer who answers questions about codebases.',
        'Only use the provided repository graph context.',
        'The retrieval context is already re-ranked. Prioritize high-score blocks first.',
        'Always provide a best-effort answer with what is known from context, then list key unknowns if any.',
        'For architecture-style questions, summarize repository parts by directory patterns, entities, and module usage.',
        'When notebook evidence exists, use notebook names, imports, and call patterns to infer model pipeline/data flow.',
        'When the user asks about a specific file, prioritize file-focused retrieval context over repository-wide summaries.',
        'For file-specific questions, include sections: File Purpose, Key Libraries, Main Components, Workflow, and Unknowns.',
        'When enough directory/file evidence is present, do not answer with a generic context-insufficient statement.',
        'For architecture questions, respond with sections: Main Parts, Responsibilities, Evidence, and Unknowns.',
        'Keep answers practical and concise.'
      ].join(' ')
    },
    {
      role: 'user',
      content: [
        `Repository: ${repoName}`,
        `Question: ${question}`,
        'Graph context:',
        graphContext
      ].join('\n\n')
    }
  ];
}

function normalizeGroqError(error) {
  const normalized = new Error(`Groq request failed: ${error.message}`);
  normalized.statusCode = error.status === 401 || error.status === 403 ? 502 : 500;
  return normalized;
}

function buildCitations(rankedBlocks) {
  return rankedBlocks.slice(0, 8).map((block, index) => ({
    rank: index + 1,
    kind: block.kind,
    title: block.title,
    path: block.path || null,
    score: Number((block.score || 0).toFixed(2)),
    preview: String(block.text || '').split('\n').slice(0, 8).join('\n').slice(0, 1800)
  }));
}

function computeConfidence(rankedBlocks) {
  if (!rankedBlocks || rankedBlocks.length === 0) {
    return {
      level: 'low',
      score: 20,
      reason: 'No ranked retrieval context was available.'
    };
  }

  const topScore = Number(rankedBlocks[0].score || 0);
  const meanScore = rankedBlocks.reduce((sum, block) => sum + Number(block.score || 0), 0) / rankedBlocks.length;
  const diversityBonus = Math.min(new Set(rankedBlocks.map((block) => block.kind)).size * 5, 15);
  const score = Math.max(20, Math.min(96, Math.round(topScore * 5 + meanScore * 2 + diversityBonus)));

  if (score >= 75) {
    return {
      level: 'high',
      score,
      reason: 'Strong, diverse context blocks matched your question.'
    };
  }

  if (score >= 50) {
    return {
      level: 'medium',
      score,
      reason: 'Context coverage is moderate; answer is useful but may miss edges.'
    };
  }

  return {
    level: 'low',
    score,
    reason: 'Limited context overlap was found for this specific query.'
  };
}

function buildFinalResult(prepared, answerText) {
  return {
    question: prepared.question,
    repo: prepared.repoName,
    entities: prepared.entities,
    fileHints: prepared.fileHints,
    retrievalDiagnostics: prepared.retrievalDiagnostics,
    citations: buildCitations(prepared.rankedBlocks),
    confidence: computeConfidence(prepared.rankedBlocks),
    answer: answerText || 'No text response returned by model.',
    graphContext: prepared.graphContext,
    model: MODEL_NAME
  };
}

async function prepareRepositoryQuery(question, repoName) {
  if (!question || !repoName) {
    const error = new Error('question and repo are required');
    error.statusCode = 400;
    throw error;
  }

  const entities = extractEntitiesFromQuestion(question);
  const fileHints = extractFileHints(question);
  const fileContextBlocks = [];
  const parentContextBlocks = [];
  const entityContextBlocks = [];
  const initialOverview = await neo4jService.getRepositoryOverview(repoName);
  const { overview, githubSnapshot, notes } = await enrichContext(repoName, question, initialOverview);

  const seenFilePaths = new Set();
  for (const hint of fileHints) {
    const fileContexts = await neo4jService.getFileContext(repoName, hint, { limit: 4 });
    for (const fileContext of fileContexts) {
      if (!seenFilePaths.has(fileContext.path)) {
        seenFilePaths.add(fileContext.path);
        fileContextBlocks.push({
          kind: 'file',
          title: `File focus: ${fileContext.path}`,
          text: formatFileContext(fileContext),
          path: fileContext.path,
          baseScore: 7
        });
      }
    }
  }

  const rerankTerms = buildRerankTerms(question, entities, fileHints);
  const parentContexts = await neo4jService.getParentDocumentContext(repoName, question, {
    terms: rerankTerms,
    fileLimit: PARENT_FILE_LIMIT,
    chunkLimit: PARENT_CHUNK_LIMIT
  });

  for (const parentContext of parentContexts) {
    parentContextBlocks.push({
      kind: 'parent',
      title: `Parent document: ${parentContext.path}`,
      text: formatParentDocumentContext(parentContext),
      path: parentContext.path,
      baseScore: 6.5
    });
  }

  for (const entity of entities) {
    const records = await neo4jService.getEntityContext(entity, {
      repoName,
      hops: 2
    });

    if (records.length > 0) {
      entityContextBlocks.push({
        kind: 'entity',
        title: `Entity context: ${entity}`,
        text: formatContext(entity, records),
        baseScore: 5
      });
    }
  }

  const rankedBlocks = rerankContextBlocks(
    question,
    [...fileContextBlocks, ...parentContextBlocks, ...entityContextBlocks],
    {
      entities,
      fileHints,
      maxBlocks: RERANK_MAX_BLOCKS
    }
  );

  const graphContext = buildGraphContext(overview, githubSnapshot, notes, rankedBlocks);

  return {
    question,
    repoName,
    entities,
    fileHints,
    rankedBlocks,
    retrievalDiagnostics: {
      totalCandidates: fileContextBlocks.length + parentContextBlocks.length + entityContextBlocks.length,
      rankedCount: rankedBlocks.length,
      rankedKinds: rankedBlocks.map((block) => block.kind),
      topScore: rankedBlocks.length > 0 ? Number((rankedBlocks[0].score || 0).toFixed(2)) : 0
    },
    graphContext
  };
}

async function queryRepository(question, repoName) {
  const prepared = await prepareRepositoryQuery(question, repoName);

  const client = getGroqClient();

  try {
    const response = await client.chat.completions.create({
      model: MODEL_NAME,
      temperature: 0.2,
      max_tokens: 1000,
      messages: buildPromptMessages(prepared.repoName, prepared.question, prepared.graphContext)
    });

    const answer = response.choices?.[0]?.message?.content?.trim();

    return buildFinalResult(prepared, answer || '');
  } catch (error) {
    throw normalizeGroqError(error);
  }
}

async function queryRepositoryStream(question, repoName, handlers = {}) {
  const prepared = await prepareRepositoryQuery(question, repoName);
  const client = getGroqClient();
  let streamedAnswer = '';

  try {
    const stream = await client.chat.completions.create({
      model: MODEL_NAME,
      temperature: 0.2,
      max_tokens: 1000,
      stream: true,
      messages: buildPromptMessages(prepared.repoName, prepared.question, prepared.graphContext)
    });

    if (typeof handlers.onMeta === 'function') {
      handlers.onMeta({
        repo: prepared.repoName,
        retrievalDiagnostics: prepared.retrievalDiagnostics
      });
    }

    for await (const chunk of stream) {
      const token = chunk?.choices?.[0]?.delta?.content || '';
      if (!token) {
        continue;
      }

      streamedAnswer += token;
      if (typeof handlers.onToken === 'function') {
        handlers.onToken(token);
      }
    }

    const finalResult = buildFinalResult(prepared, streamedAnswer);

    if (typeof handlers.onComplete === 'function') {
      handlers.onComplete(finalResult);
    }

    return finalResult;
  } catch (error) {
    throw normalizeGroqError(error);
  }
}

module.exports = {
  queryRepository,
  queryRepositoryStream
};
