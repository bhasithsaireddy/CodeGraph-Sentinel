 const axios = require('axios');

const GITHUB_API = 'https://api.github.com';
const CODE_EXTENSIONS = new Set([
  '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx',
  '.py', '.java', '.cpp', '.c', '.h', '.hpp',
  '.go', '.rb', '.php', '.cs', '.swift', '.kt',
  '.rs', '.scala', '.sql', '.ipynb'
]);

const ARCHITECTURE_EXTENSIONS = new Set([
  ...CODE_EXTENSIONS,
  '.ipynb', '.md', '.rst', '.txt',
  '.yml', '.yaml', '.json', '.toml',
  '.ini', '.cfg', '.conf', '.csv', '.tsv',
  '.sh', '.bat', '.ps1', '.dockerfile'
]);

function createGithubClient() {
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'codegraph-backend'
  };

  if (process.env.GITHUB_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  return axios.create({
    baseURL: GITHUB_API,
    headers,
    timeout: 20000
  });
}

const githubAPI = createGithubClient();

function normalizeGithubError(error, fallbackMessage) {
  if (error.response) {
    const statusCode = error.response.status;
    const githubMessage = error.response.data?.message;
    const normalized = new Error(githubMessage || fallbackMessage);
    normalized.statusCode = statusCode;
    return normalized;
  }

  const normalized = new Error(fallbackMessage || error.message);
  normalized.statusCode = 500;
  return normalized;
}

function encodePath(path) {
  return path
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

function shouldIncludeFile(fileName, options = {}) {
  if (options.includeAllFiles) {
    return true;
  }

  const allowedExtensions = options.includeArchitectureFiles ? ARCHITECTURE_EXTENSIONS : CODE_EXTENSIONS;
  const lower = fileName.toLowerCase();

  for (const ext of allowedExtensions) {
    if (lower.endsWith(ext)) {
      return true;
    }
  }

  if (options.includeArchitectureFiles && lower === 'dockerfile') {
    return true;
  }

  return false;
}

async function fetchRepoInfo(owner, repo) {
  try {
    const response = await githubAPI.get(`/repos/${owner}/${repo}`);
    return response.data;
  } catch (error) {
    throw normalizeGithubError(error, `Failed to fetch repository info for ${owner}/${repo}`);
  }
}

async function fetchRepoContents(owner, repo, path = '') {
  const pathSuffix = path ? `/${encodePath(path)}` : '';
  const endpoint = `/repos/${owner}/${repo}/contents${pathSuffix}`;
  const response = await githubAPI.get(endpoint);
  return Array.isArray(response.data) ? response.data : [response.data];
}

async function fetchRepoFiles(owner, repo, options = {}) {
  const maxFiles = Math.max(1, Math.min(Number(options.maxFiles) || 200, 500));
  const maxDepth = Math.max(0, Math.min(Number(options.maxDepth) || 4, 10));
  const startPath = options.path || '';
  const includeArchitectureFiles = Boolean(options.includeArchitectureFiles);
  const includeAllFiles = Boolean(options.includeAllFiles);

  const queue = [{ path: startPath, depth: 0 }];
  const collectedFiles = [];

  try {
    while (queue.length > 0 && collectedFiles.length < maxFiles) {
      const current = queue.shift();
      const items = await fetchRepoContents(owner, repo, current.path);

      for (const item of items) {
        if (item.type === 'dir' && current.depth < maxDepth) {
          queue.push({ path: item.path, depth: current.depth + 1 });
          continue;
        }

        if (item.type === 'file' && shouldIncludeFile(item.name, { includeArchitectureFiles, includeAllFiles })) {
          collectedFiles.push({
            name: item.name,
            path: item.path,
            size: item.size,
            sha: item.sha,
            url: item.html_url,
            downloadUrl: item.download_url
          });

          if (collectedFiles.length >= maxFiles) {
            break;
          }
        }
      }
    }

    return collectedFiles;
  } catch (error) {
    throw normalizeGithubError(error, `Failed to fetch repository files for ${owner}/${repo}`);
  }
}

async function fetchFileContent(owner, repo, filePath) {
  const encodedPath = encodePath(filePath);
  const endpoint = `/repos/${owner}/${repo}/contents/${encodedPath}`;

  try {
    const metadataResponse = await githubAPI.get(endpoint);
    const metadata = metadataResponse.data;

    if (metadata?.content && metadata?.encoding === 'base64') {
      return Buffer.from(metadata.content, 'base64').toString('utf8');
    }

    if (metadata?.download_url) {
      const downloadResponse = await axios.get(metadata.download_url, {
        timeout: 30000,
        responseType: 'text'
      });

      if (typeof downloadResponse.data === 'string') {
        return downloadResponse.data;
      }

      return JSON.stringify(downloadResponse.data);
    }

    const rawResponse = await githubAPI.get(endpoint, {
      headers: { Accept: 'application/vnd.github.raw' }
    });

    if (typeof rawResponse.data === 'string') {
      return rawResponse.data;
    }

    if (rawResponse.data?.content) {
      return Buffer.from(rawResponse.data.content, 'base64').toString('utf8');
    }

    throw new Error(`Unexpected payload while fetching ${filePath}`);
  } catch (error) {
    throw normalizeGithubError(error, `Failed to fetch file content for ${owner}/${repo}:${filePath}`);
  }
}

module.exports = {
  fetchRepoInfo,
  fetchRepoFiles,
  fetchFileContent
};
