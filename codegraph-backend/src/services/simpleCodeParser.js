const path = require('path');

const LANGUAGE_BY_EXTENSION = {
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.py': 'python',
  '.java': 'java',
  '.cpp': 'cpp',
  '.c': 'c',
  '.go': 'go',
  '.rb': 'ruby',
  '.php': 'php',
  '.cs': 'csharp',
  '.rs': 'rust'
};

const NOTEBOOK_EXTENSION = '.ipynb';
const MAX_NOTEBOOK_CHUNK_TEXT_LENGTH = 6000;
const CALL_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'function', 'def',
  'class', 'return', 'elif', 'with', 'lambda'
]);

function inferLanguage(filePath) {
  const ext = path.extname(filePath || '').toLowerCase();

  if (ext === NOTEBOOK_EXTENSION) {
    return 'jupyter-notebook';
  }

  return LANGUAGE_BY_EXTENSION[ext] || 'unknown';
}

function normalizeSource(source) {
  if (Array.isArray(source)) {
    return source.join('');
  }

  if (typeof source === 'string') {
    return source;
  }

  return '';
}

function normalizeText(value) {
  return String(value || '').replace(/\r\n/g, '\n');
}

function estimateTokenCount(text) {
  const normalized = normalizeText(text).trim();
  if (!normalized) {
    return 0;
  }

  return normalized.split(/\s+/).length;
}

function truncateText(text, maxLength) {
  const normalized = normalizeText(text);
  if (normalized.length <= maxLength) {
    return normalized;
  }

  return `${normalized.slice(0, maxLength - 3)}...`;
}

function parseImports(line) {
  const modules = [];

  const esmNamedMatch = line.match(/^\s*import\s+.*?from\s+['\"]([^'\"]+)['\"]/);
  if (esmNamedMatch) {
    modules.push(esmNamedMatch[1]);
  }

  const esmSideEffectMatch = line.match(/^\s*import\s+['\"]([^'\"]+)['\"]/);
  if (esmSideEffectMatch) {
    modules.push(esmSideEffectMatch[1]);
  }

  const cjsMatch = line.match(/^\s*(?:const|let|var)\s+.*?=\s*require\(\s*['\"]([^'\"]+)['\"]\s*\)/);
  if (cjsMatch) {
    modules.push(cjsMatch[1]);
  }

  const pyFromImportMatch = line.match(/^\s*from\s+([A-Za-z_][A-Za-z0-9_\.]*)\s+import\s+/);
  if (pyFromImportMatch) {
    modules.push(pyFromImportMatch[1]);
  }

  const pyImportMatch = line.match(/^\s*import\s+(.+)/);
  if (pyImportMatch) {
    const candidates = pyImportMatch[1]
      .split(',')
      .map((part) => part.trim().split(/\s+as\s+/i)[0].trim())
      .filter((part) => /^[A-Za-z_][A-Za-z0-9_\.]*$/.test(part));

    candidates.forEach((candidate) => modules.push(candidate));
  }

  return [...new Set(modules)];
}

function extractFromText(source, entities, options = {}) {
  const lineOffset = Number(options.lineOffset) || 0;
  const lines = String(source || '').split('\n');

  lines.forEach((line, index) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('//') || trimmed.startsWith('#')) {
      return;
    }

    const lineNumber = index + 1 + lineOffset;

    const functionDeclarationMatch = line.match(/^\s*(?:export\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/);
    if (functionDeclarationMatch) {
      entities.functions.push({
        name: functionDeclarationMatch[1],
        line: lineNumber,
        type: 'function'
      });
    }

    const pythonFunctionMatch = line.match(/^\s*(?:async\s+)?def\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/);
    if (pythonFunctionMatch) {
      entities.functions.push({
        name: pythonFunctionMatch[1],
        line: lineNumber,
        type: 'function'
      });
    }

    const arrowFunctionMatch = line.match(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][A-Za-z0-9_$]*)\s*=>/);
    if (arrowFunctionMatch) {
      entities.functions.push({
        name: arrowFunctionMatch[1],
        line: lineNumber,
        type: 'function'
      });
    }

    const classMatch = line.match(/^\s*(?:export\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (classMatch) {
      entities.classes.push({
        name: classMatch[1],
        line: lineNumber,
        type: 'class'
      });
    }

    const pythonClassMatch = line.match(/^\s*class\s+([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|:)/);
    if (pythonClassMatch) {
      entities.classes.push({
        name: pythonClassMatch[1],
        line: lineNumber,
        type: 'class'
      });
    }

    const variableMatch = line.match(/^\s*(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
    if (variableMatch) {
      entities.variables.push({
        name: variableMatch[1],
        line: lineNumber,
        type: 'variable'
      });
    }

    const pythonVariableMatch = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*[^=]/);
    if (pythonVariableMatch) {
      entities.variables.push({
        name: pythonVariableMatch[1],
        line: lineNumber,
        type: 'variable'
      });
    }

    const importModules = parseImports(line);
    importModules.forEach((importModule) => {
      entities.imports.push({
        statement: line.trim(),
        module: importModule,
        line: lineNumber
      });
    });

    const callMatches = line.match(/\b([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/g);
    if (callMatches) {
      callMatches.forEach((match) => {
        const callName = match.replace(/\s*\($/, '');
        if (!CALL_KEYWORDS.has(callName)) {
          entities.calls.push({
            name: callName,
            line: lineNumber,
            type: 'call'
          });
        }
      });
    }
  });

  return lines.length;
}

function parseNotebook(code, filePath) {
  let notebook;
  try {
    notebook = JSON.parse(String(code || ''));
  } catch {
    return null;
  }

  if (!notebook || !Array.isArray(notebook.cells)) {
    return null;
  }

  const entities = {
    functions: [],
    classes: [],
    variables: [],
    imports: [],
    calls: []
  };

  const notebookLanguage = String(
    notebook?.metadata?.kernelspec?.language ||
    notebook?.metadata?.language_info?.name ||
    'python'
  ).toLowerCase();

  let lineCursor = 1;
  let codeCells = 0;
  let markdownCells = 0;
  const codeCellDetails = [];

  notebook.cells.forEach((cell) => {
    const cellType = String(cell?.cell_type || '').toLowerCase();
    const source = normalizeText(normalizeSource(cell?.source));
    const lineCount = Math.max(1, source.split('\n').length);

    if (cellType === 'code') {
      codeCells += 1;
      const cellIndex = codeCells;
      const cellLanguage = String(cell?.metadata?.language || notebookLanguage || 'python').toLowerCase();
      extractFromText(source, entities, {
        lineOffset: lineCursor - 1,
        language: cellLanguage
      });

      const trimmedSource = source.trim();
      if (trimmedSource) {
        codeCellDetails.push({
          chunkId: `cell_${cellIndex}`,
          chunkType: 'notebook_code_cell',
          cellIndex,
          lineStart: lineCursor,
          lineEnd: lineCursor + lineCount - 1,
          tokenCount: estimateTokenCount(trimmedSource),
          text: truncateText(trimmedSource, MAX_NOTEBOOK_CHUNK_TEXT_LENGTH)
        });
      }
    }

    if (cellType === 'markdown') {
      markdownCells += 1;
    }

    lineCursor += lineCount + 1;
  });

  return {
    filePath,
    entities,
    totalLines: Math.max(0, lineCursor - 1),
    language: 'jupyter-notebook',
    notebook: {
      codeCells,
      markdownCells,
      language: notebookLanguage,
      codeCellDetails
    }
  };
}

function extractEntities(code, filePath) {
  const language = inferLanguage(filePath);

  if (language === 'jupyter-notebook') {
    const notebookResult = parseNotebook(code, filePath);
    if (notebookResult) {
      return notebookResult;
    }
  }

  const entities = {
    functions: [],
    classes: [],
    variables: [],
    imports: [],
    calls: []
  };

  const totalLines = extractFromText(code, entities, {
    lineOffset: 0,
    language
  });

  return {
    filePath,
    entities,
    totalLines,
    language
  };
}

module.exports = {
  extractEntities,
  inferLanguage
};
