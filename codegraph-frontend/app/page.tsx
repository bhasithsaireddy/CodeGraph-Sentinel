'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import QueryInput from './components/QueryInput';
import RepoInput from './components/RepoInput';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const CHAT_STORAGE_KEY = 'codegraph.chatState.v1';
const AUTH_TOKEN_STORAGE_KEY = 'codegraph.auth.token.v1';
const AUTH_USER_STORAGE_KEY = 'codegraph.auth.user.v1';
const MAX_MESSAGES_PER_CHAT = 50;
const INGESTION_POLL_MS = 1400;
const INGESTION_TIMEOUT_MS = 12 * 60 * 1000;

type AuthUser = {
  id: string;
  email: string;
  name: string;
  role?: 'admin' | 'member' | 'viewer';
  createdAt?: string;
};

type AuthResponse = {
  success: boolean;
  user: AuthUser;
  token: string;
};

type RepoInfo = {
  fullName: string;
  name: string;
  description: string | null;
  language: string | null;
  stars: number;
  forks: number;
  defaultBranch: string;
};

type RepoFile = {
  name: string;
  path: string;
  size: number;
};

type FetchRepoResponse = {
  success: boolean;
  repo: RepoInfo;
  files: RepoFile[];
  fileCount: number;
};

type IngestionSummary = {
  repo: string;
  maxFiles: number;
  discoveredFiles: number;
  processedFiles: number;
  failedFiles: number;
  notebookFiles?: number;
  notebookCodeCells?: number;
  notebookMarkdownCells?: number;
  entities: {
    functions: number;
    classes: number;
    variables: number;
    calls?: number;
    imports: number;
  };
  errors: Array<{
    file: string;
    message: string;
  }>;
};

type Citation = {
  rank: number;
  kind: string;
  title: string;
  path: string | null;
  score: number;
  preview: string;
};

type ConfidenceInfo = {
  level: 'low' | 'medium' | 'high';
  score: number;
  reason: string;
};

type RagResponse = {
  question: string;
  repo: string;
  entities: string[];
  fileHints?: string[];
  retrievalDiagnostics?: {
    totalCandidates: number;
    rankedCount: number;
    rankedKinds: string[];
    topScore?: number;
  };
  citations?: Citation[];
  confidence?: ConfidenceInfo;
  answer: string;
  graphContext: string;
  model: string;
};

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  model?: string;
  graphContext?: string;
  citations?: Citation[];
  confidence?: ConfidenceInfo;
  retrievalDiagnostics?: RagResponse['retrievalDiagnostics'];
  sourceQuestion?: string;
  isError?: boolean;
};

type IngestionJob = {
  id: string;
  owner: string;
  repo: string;
  status: 'queued' | 'running' | 'completed' | 'failed';
  attempt: number;
  maxAttempts: number;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  progress: {
    phase: string;
    message: string;
    totalFiles: number;
    completedFiles: number;
    processedFiles: number;
    failedFiles: number;
    currentFile?: string;
    updatedAt: string;
  };
  result: IngestionSummary | null;
  error: string | null;
};

type ChatThread = {
  id: string;
  repo: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
};

type PersistedChatState = {
  threads: ChatThread[];
  selectedRepo: string;
  activeChatId: string | null;
};

type EvaluationCase = {
  id: string;
  name: string;
  question: string;
  expectedKeywords: string[];
};

type EvaluationResult = {
  caseId: string;
  name: string;
  question: string;
  latencyMs: number;
  passed: boolean;
  keywordHitRate: number | null;
  matchedKeywords: string[];
  expectedKeywords: string[];
  confidenceScore: number;
  confidenceLevel: 'low' | 'medium' | 'high';
  citationCount: number;
  answerPreview?: string;
  error?: string;
};

type EvaluationRun = {
  id: string;
  repo: string;
  createdAt: string;
  summary: {
    total: number;
    passed: number;
    passRate: number;
    avgLatencyMs: number;
    avgConfidence: number;
    avgKeywordHitRate: number | null;
  };
  results: EvaluationResult[];
};

async function requestJson<T>(url: string, init: RequestInit): Promise<T> {
  const response = await fetch(url, init);

  const rawBody = await response.text();
  let parsedBody: unknown = null;

  if (rawBody) {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      throw new Error(`Invalid JSON response from ${url}`);
    }
  }

  if (!response.ok) {
    const fallbackMessage = `Request failed with status ${response.status}`;
    const message =
      typeof parsedBody === 'object' &&
      parsedBody !== null &&
      'error' in parsedBody &&
      typeof (parsedBody as { error?: unknown }).error === 'string'
        ? ((parsedBody as { error: string }).error)
        : fallbackMessage;

    throw new Error(message);
  }

  return parsedBody as T;
}

async function postJson<T>(url: string, payload: unknown): Promise<T> {
  return postJsonWithToken<T>(url, payload);
}

async function postJsonWithToken<T>(url: string, payload: unknown, token?: string): Promise<T> {
  const headers: HeadersInit = {
    'Content-Type': 'application/json'
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return requestJson<T>(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload)
  });
}

async function getJson<T>(url: string): Promise<T> {
  return getJsonWithToken<T>(url);
}

async function getJsonWithToken<T>(url: string, token?: string): Promise<T> {
  const headers: HeadersInit = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return requestJson<T>(url, {
    method: 'GET',
    headers
  });
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const units = ['KB', 'MB', 'GB'];
  let size = bytes / 1024;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }

  return `${size.toFixed(1)} ${units[unitIndex]}`;
}

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function summarizeTitle(text: string): string {
  const normalized = String(text || '').trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return 'New Chat';
  }

  if (normalized.length <= 52) {
    return normalized;
  }

  return `${normalized.slice(0, 49)}...`;
}

function sortThreadsByUpdate(threads: ChatThread[]): ChatThread[] {
  return [...threads].sort((a, b) => {
    const aTime = new Date(a.updatedAt).getTime();
    const bTime = new Date(b.updatedAt).getTime();
    return bTime - aTime;
  });
}

function formatTime(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString([], {
    hour: '2-digit',
    minute: '2-digit',
    month: 'short',
    day: 'numeric'
  });
}

function getConfidenceBadgeClass(level: ConfidenceInfo['level']): string {
  if (level === 'high') {
    return 'border-emerald-300 bg-emerald-50 text-emerald-700';
  }

  if (level === 'medium') {
    return 'border-amber-300 bg-amber-50 text-amber-700';
  }

  return 'border-red-300 bg-red-50 text-red-700';
}

function buildChatStorageKey(userId: string | null): string {
  const normalized = String(userId || '').trim();
  if (!normalized) {
    return `${CHAT_STORAGE_KEY}.guest`;
  }

  return `${CHAT_STORAGE_KEY}.${normalized}`;
}

type StreamQueryHandlers = {
  signal: AbortSignal;
  token?: string;
  onToken: (token: string) => void;
  onFinal: (payload: RagResponse) => void;
};

function parseSseBlock(rawBlock: string): { event: string; payload: unknown } | null {
  const lines = rawBlock.split('\n');
  let eventName = 'message';
  const dataLines: string[] = [];

  for (const line of lines) {
    if (line.startsWith('event:')) {
      eventName = line.slice(6).trim() || 'message';
      continue;
    }

    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).trim());
    }
  }

  if (dataLines.length === 0) {
    return null;
  }

  const rawData = dataLines.join('\n');
  let payload: unknown = null;

  try {
    payload = JSON.parse(rawData);
  } catch {
    payload = rawData;
  }

  return {
    event: eventName,
    payload
  };
}

async function streamRagQuery(
  payload: { question: string; repo: string },
  handlers: StreamQueryHandlers
): Promise<void> {
  const response = await fetch(`${API_URL}/api/rag/query-stream`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(handlers.token ? { Authorization: `Bearer ${handlers.token}` } : {})
    },
    body: JSON.stringify(payload),
    signal: handlers.signal
  });

  if (!response.ok) {
    const body = await response.text();
    try {
      const parsed = JSON.parse(body) as { error?: string };
      throw new Error(parsed.error || `Request failed with status ${response.status}`);
    } catch {
      throw new Error(body || `Request failed with status ${response.status}`);
    }
  }

  if (!response.body) {
    throw new Error('Streaming response body is unavailable.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const consumeBlock = (block: string) => {
    const parsed = parseSseBlock(block);
    if (!parsed) {
      return;
    }

    if (parsed.event === 'token') {
      const token =
        typeof parsed.payload === 'object' &&
        parsed.payload !== null &&
        'token' in parsed.payload &&
        typeof (parsed.payload as { token?: unknown }).token === 'string'
          ? (parsed.payload as { token: string }).token
          : '';

      if (token) {
        handlers.onToken(token);
      }

      return;
    }

    if (parsed.event === 'final') {
      handlers.onFinal(parsed.payload as RagResponse);
      return;
    }

    if (parsed.event === 'error') {
      const message =
        typeof parsed.payload === 'object' &&
        parsed.payload !== null &&
        'error' in parsed.payload &&
        typeof (parsed.payload as { error?: unknown }).error === 'string'
          ? (parsed.payload as { error: string }).error
          : 'Unexpected stream error';
      throw new Error(message);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    buffer += decoder.decode(value, { stream: true });
    let boundary = buffer.indexOf('\n\n');

    while (boundary >= 0) {
      const block = buffer.slice(0, boundary).trim();
      buffer = buffer.slice(boundary + 2);
      if (block) {
        consumeBlock(block);
      }

      boundary = buffer.indexOf('\n\n');
    }
  }

  const remaining = buffer.trim();
  if (remaining) {
    consumeBlock(remaining);
  }
}

export default function Home() {
  const [authToken, setAuthToken] = useState('');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [authName, setAuthName] = useState('');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [isAuthLoading, setIsAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [repoInfo, setRepoInfo] = useState<RepoInfo | null>(null);
  const [files, setFiles] = useState<RepoFile[]>([]);
  const [selectedRepo, setSelectedRepo] = useState('');
  const [ingestionSummary, setIngestionSummary] = useState<IngestionSummary | null>(null);
  const [ingestionJob, setIngestionJob] = useState<IngestionJob | null>(null);
  const [chatThreads, setChatThreads] = useState<ChatThread[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [chatSearch, setChatSearch] = useState('');
  const [isStorageHydrated, setIsStorageHydrated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLoadingRepo, setIsLoadingRepo] = useState(false);
  const [isIngesting, setIsIngesting] = useState(false);
  const [isQuerying, setIsQuerying] = useState(false);
  const [evalCases, setEvalCases] = useState<EvaluationCase[]>([]);
  const [evalRuns, setEvalRuns] = useState<EvaluationRun[]>([]);
  const [isEvalLoading, setIsEvalLoading] = useState(false);
  const [isEvalRunning, setIsEvalRunning] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const activeQueryAbortRef = useRef<AbortController | null>(null);
  const chatStorageKey = useMemo(() => buildChatStorageKey(authUser?.id || null), [authUser?.id]);
  const currentRole = authUser?.role || 'member';
  const canIngest = currentRole === 'admin' || currentRole === 'member';
  const canRunEvaluation = currentRole === 'admin' || currentRole === 'member';

  const topFiles = useMemo(() => files.slice(0, 8), [files]);
  const repoThreads = useMemo(
    () => sortThreadsByUpdate(chatThreads.filter((thread) => thread.repo === selectedRepo)),
    [chatThreads, selectedRepo]
  );

  const allThreads = useMemo(() => sortThreadsByUpdate(chatThreads), [chatThreads]);

  const filteredThreads = useMemo(() => {
    const normalized = chatSearch.trim().toLowerCase();
    if (!normalized) {
      return allThreads;
    }

    return allThreads.filter((thread) => {
      if (thread.title.toLowerCase().includes(normalized) || thread.repo.toLowerCase().includes(normalized)) {
        return true;
      }

      return thread.messages.some((message) => message.content.toLowerCase().includes(normalized));
    });
  }, [allThreads, chatSearch]);

  const activeChat = useMemo(
    () => chatThreads.find((thread) => thread.id === activeChatId) || null,
    [chatThreads, activeChatId]
  );

  const lastUserQuestion = useMemo(() => {
    if (!activeChat) {
      return null;
    }

    for (let index = activeChat.messages.length - 1; index >= 0; index -= 1) {
      const message = activeChat.messages[index];
      if (message.role === 'user') {
        return message.content;
      }
    }

    return null;
  }, [activeChat]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    try {
      const rawToken = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
      const rawUser = window.localStorage.getItem(AUTH_USER_STORAGE_KEY);

      if (rawToken && rawUser) {
        const parsedUser = JSON.parse(rawUser) as AuthUser;
        if (parsedUser && parsedUser.id && parsedUser.email) {
          setAuthToken(rawToken);
          setAuthUser({
            ...parsedUser,
            role: parsedUser.role || 'member'
          });
          setAuthEmail(parsedUser.email);
        }
      }
    } catch {
      // Ignore invalid auth payloads and continue with clean state.
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    if (authToken && authUser) {
      window.localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, authToken);
      window.localStorage.setItem(AUTH_USER_STORAGE_KEY, JSON.stringify(authUser));
      return;
    }

    window.localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    window.localStorage.removeItem(AUTH_USER_STORAGE_KEY);
  }, [authToken, authUser]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    setIsStorageHydrated(false);
    setRepoInfo(null);
    setFiles([]);
    setIngestionSummary(null);
    setIngestionJob(null);
    setError(null);

    try {
      const raw = window.localStorage.getItem(chatStorageKey);
      if (!raw) {
        setChatThreads([]);
        setSelectedRepo('');
        setActiveChatId(null);
        return;
      }

      const parsed = JSON.parse(raw) as PersistedChatState;
      setChatThreads(Array.isArray(parsed.threads) ? parsed.threads : []);
      setSelectedRepo(typeof parsed.selectedRepo === 'string' ? parsed.selectedRepo : '');
      setActiveChatId(typeof parsed.activeChatId === 'string' || parsed.activeChatId === null ? parsed.activeChatId : null);
    } catch {
      setChatThreads([]);
      setSelectedRepo('');
      setActiveChatId(null);
    } finally {
      setIsStorageHydrated(true);
    }
  }, [chatStorageKey]);

  useEffect(() => {
    if (!isStorageHydrated || typeof window === 'undefined' || !authUser) {
      return;
    }

    const payload: PersistedChatState = {
      threads: chatThreads,
      selectedRepo,
      activeChatId
    };

    window.localStorage.setItem(chatStorageKey, JSON.stringify(payload));
  }, [isStorageHydrated, chatThreads, selectedRepo, activeChatId, chatStorageKey, authUser]);

  useEffect(() => {
    if (!authToken || !authUser) {
      setEvalCases([]);
      setEvalRuns([]);
      setEvalError(null);
      return;
    }

    let cancelled = false;

    const loadEvalData = async () => {
      setIsEvalLoading(true);
      setEvalError(null);

      try {
        const [casesResp, runsResp] = await Promise.all([
          getJsonWithToken<{ success: boolean; cases: EvaluationCase[] }>(`${API_URL}/api/eval/cases`, authToken),
          getJsonWithToken<{ success: boolean; runs: EvaluationRun[] }>(`${API_URL}/api/eval/runs?limit=6`, authToken)
        ]);

        if (cancelled) {
          return;
        }

        setEvalCases(Array.isArray(casesResp.cases) ? casesResp.cases : []);
        setEvalRuns(Array.isArray(runsResp.runs) ? runsResp.runs : []);
      } catch (loadError) {
        if (!cancelled) {
          setEvalError((loadError as Error).message);
        }
      } finally {
        if (!cancelled) {
          setIsEvalLoading(false);
        }
      }
    };

    void loadEvalData();

    return () => {
      cancelled = true;
    };
  }, [authToken, authUser]);

  useEffect(() => {
    return () => {
      activeQueryAbortRef.current?.abort();
    };
  }, []);

  const requireAuthToken = () => {
    if (!authToken) {
      throw new Error('Please sign in to continue.');
    }

    return authToken;
  };

  const handleAuthSubmit = async () => {
    if (isAuthLoading) {
      return;
    }

    setAuthError(null);
    setIsAuthLoading(true);

    try {
      const endpoint = authMode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const payload =
        authMode === 'login'
          ? { email: authEmail, password: authPassword }
          : { name: authName, email: authEmail, password: authPassword };

      const result = await postJson<AuthResponse>(`${API_URL}${endpoint}`, payload);
      setAuthToken(result.token);
      setAuthUser({
        ...result.user,
        role: result.user.role || 'member'
      });
      setAuthEmail(result.user.email);
      setAuthPassword('');
      setAuthName(result.user.name || '');
    } catch (requestError) {
      setAuthError((requestError as Error).message);
    } finally {
      setIsAuthLoading(false);
    }
  };

  const handleSignOut = () => {
    activeQueryAbortRef.current?.abort();
    setAuthToken('');
    setAuthUser(null);
    setAuthPassword('');
    setAuthError(null);
    setRepoInfo(null);
    setFiles([]);
    setSelectedRepo('');
    setIngestionSummary(null);
    setIngestionJob(null);
    setChatThreads([]);
    setActiveChatId(null);
    setError(null);
    setEvalRuns([]);
    setEvalCases([]);
    setEvalError(null);
  };

  const handleRunEvaluation = async () => {
    if (!selectedRepo || isEvalRunning) {
      return;
    }

    if (!canRunEvaluation) {
      setEvalError('Viewer role cannot run evaluation suites. Ask an admin/member account.');
      return;
    }

    setEvalError(null);
    setIsEvalRunning(true);

    try {
      const token = requireAuthToken();
      const response = await postJsonWithToken<{ success: boolean; run: EvaluationRun }>(
        `${API_URL}/api/eval/run`,
        {
          repo: selectedRepo,
          maxCases: 5
        },
        token
      );

      setEvalRuns((prev) => [response.run, ...prev.filter((item) => item.id !== response.run.id)].slice(0, 10));
    } catch (runError) {
      setEvalError((runError as Error).message);
    } finally {
      setIsEvalRunning(false);
    }
  };

  const handleAddEvaluationCase = async () => {
    if (typeof window === 'undefined') {
      return;
    }

    if (!canRunEvaluation) {
      setEvalError('Viewer role cannot create evaluation cases.');
      return;
    }

    const name = window.prompt('Case name', 'Repository API Surface');
    if (name === null) {
      return;
    }

    const question = window.prompt('Case question', 'Summarize the API routes and their responsibilities.');
    if (question === null) {
      return;
    }

    const keywordsRaw = window.prompt('Expected keywords (comma-separated)', 'api,routes,responsibilities');
    if (keywordsRaw === null) {
      return;
    }

    const expectedKeywords = keywordsRaw
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
      .slice(0, 12);

    try {
      const token = requireAuthToken();
      const response = await postJsonWithToken<{ success: boolean; case: EvaluationCase }>(
        `${API_URL}/api/eval/cases`,
        {
          name,
          question,
          expectedKeywords
        },
        token
      );

      setEvalCases((prev) => [response.case, ...prev.filter((item) => item.id !== response.case.id)]);
    } catch (caseError) {
      setEvalError((caseError as Error).message);
    }
  };

  const createChatForRepo = (repo: string) => {
    const existingCount = chatThreads.filter((thread) => thread.repo === repo).length;
    const now = new Date().toISOString();
    const newChat: ChatThread = {
      id: createId('chat'),
      repo,
      title: `Chat ${existingCount + 1}`,
      createdAt: now,
      updatedAt: now,
      messages: []
    };

    setChatThreads((prev) => [newChat, ...prev]);
    setActiveChatId(newChat.id);
    return newChat.id;
  };

  const ensureActiveChatForRepo = (repo: string) => {
    const currentActive = chatThreads.find((thread) => thread.id === activeChatId && thread.repo === repo);
    if (currentActive) {
      return currentActive.id;
    }

    const latestRepoChat = sortThreadsByUpdate(chatThreads.filter((thread) => thread.repo === repo))[0];
    if (latestRepoChat) {
      setActiveChatId(latestRepoChat.id);
      return latestRepoChat.id;
    }

    return createChatForRepo(repo);
  };

  const appendMessage = (threadId: string, message: ChatMessage) => {
    setChatThreads((prev) =>
      prev.map((thread) => {
        if (thread.id !== threadId) {
          return thread;
        }

        const nextMessages = [...thread.messages, message].slice(-MAX_MESSAGES_PER_CHAT);
        let nextTitle = thread.title;

        const hasUserMessage = thread.messages.some((item) => item.role === 'user');
        if (!hasUserMessage && message.role === 'user') {
          nextTitle = summarizeTitle(message.content);
        }

        return {
          ...thread,
          title: nextTitle,
          updatedAt: new Date().toISOString(),
          messages: nextMessages
        };
      })
    );
  };

  const updateMessage = (threadId: string, messageId: string, updater: (message: ChatMessage) => ChatMessage) => {
    setChatThreads((prev) =>
      prev.map((thread) => {
        if (thread.id !== threadId) {
          return thread;
        }

        let hasChanged = false;
        const nextMessages = thread.messages.map((message) => {
          if (message.id !== messageId) {
            return message;
          }

          hasChanged = true;
          return updater(message);
        });

        if (!hasChanged) {
          return thread;
        }

        return {
          ...thread,
          updatedAt: new Date().toISOString(),
          messages: nextMessages
        };
      })
    );
  };

  const pollIngestionJob = async (jobId: string): Promise<IngestionSummary> => {
    const token = requireAuthToken();
    const started = Date.now();

    while (Date.now() - started < INGESTION_TIMEOUT_MS) {
      const statusData = await getJsonWithToken<{ success: boolean; job: IngestionJob }>(
        `${API_URL}/api/github/ingest-status/${encodeURIComponent(jobId)}`,
        token
      );

      setIngestionJob(statusData.job);

      if (statusData.job.status === 'completed') {
        if (statusData.job.result) {
          return statusData.job.result;
        }

        throw new Error('Ingestion finished without a summary payload.');
      }

      if (statusData.job.status === 'failed') {
        throw new Error(statusData.job.error || 'Ingestion job failed.');
      }

      await wait(INGESTION_POLL_MS);
    }

    throw new Error('Ingestion timed out while waiting for completion.');
  };

  const handleLoadRepo = async (owner: string, repo: string) => {
    setError(null);
    setIngestionSummary(null);
    setIngestionJob(null);
    setIsLoadingRepo(true);

    try {
      const token = requireAuthToken();
      const repoData = await postJsonWithToken<FetchRepoResponse>(`${API_URL}/api/github/fetch-repo`, {
        owner,
        repo,
        maxFiles: 120
      }, token);

      const repoKey = `${owner}/${repo}`;
      setSelectedRepo(repoKey);
      setRepoInfo(repoData.repo);
      setFiles(repoData.files || []);

      const latestRepoChat = sortThreadsByUpdate(chatThreads.filter((thread) => thread.repo === repoKey))[0];
      if (latestRepoChat) {
        setActiveChatId(latestRepoChat.id);
      } else {
        createChatForRepo(repoKey);
      }

      setIsLoadingRepo(false);

      if (!canIngest) {
        setIngestionSummary(null);
        setIngestionJob(null);
        setError('Viewer role can load repository metadata but cannot run ingestion jobs.');
        return;
      }

      setIsIngesting(true);
      const queued = await postJsonWithToken<{ success: boolean; job: IngestionJob }>(
        `${API_URL}/api/github/ingest-repo-queued`,
        {
          owner,
          repo,
          maxFiles: 120,
          maxDepth: 6,
          retries: 1
        },
        token
      );

      setIngestionJob(queued.job);
      const summary = await pollIngestionJob(queued.job.id);
      setIngestionSummary(summary);
    } catch (requestError) {
      setError((requestError as Error).message);
    } finally {
      setIsLoadingRepo(false);
      setIsIngesting(false);
    }
  };

  const handleQuery = async (question: string) => {
    if (!selectedRepo || isQuerying) {
      return;
    }

    if (!authToken) {
      setError('Please sign in to query repositories.');
      return;
    }

    setError(null);
    const threadId = ensureActiveChatForRepo(selectedRepo);
    const userMessage: ChatMessage = {
      id: createId('msg_user'),
      role: 'user',
      content: question,
      createdAt: new Date().toISOString()
    };
    appendMessage(threadId, userMessage);

    const assistantMessageId = createId('msg_assistant');
    appendMessage(threadId, {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      sourceQuestion: question
    });

    const abortController = new AbortController();
    activeQueryAbortRef.current = abortController;
    let finalPayload: RagResponse | null = null;

    setIsQuerying(true);
    try {
      await streamRagQuery(
        {
          question,
          repo: selectedRepo
        },
        {
          signal: abortController.signal,
          token: authToken,
          onToken: (token) => {
            updateMessage(threadId, assistantMessageId, (message) => ({
              ...message,
              content: `${message.content}${token}`
            }));
          },
          onFinal: (payload) => {
            finalPayload = payload;
          }
        }
      );

      if (finalPayload) {
        updateMessage(threadId, assistantMessageId, (message) => ({
          ...message,
          content: finalPayload?.answer || message.content,
          model: finalPayload?.model,
          graphContext: String(finalPayload?.graphContext || '').slice(0, 20000),
          citations: finalPayload?.citations || [],
          confidence: finalPayload?.confidence,
          retrievalDiagnostics: finalPayload?.retrievalDiagnostics,
          sourceQuestion: finalPayload?.question || question,
          isError: false
        }));
      } else {
        updateMessage(threadId, assistantMessageId, (message) => ({
          ...message,
          content: message.content || 'No response was returned by the stream.',
          isError: !message.content
        }));
      }
    } catch (requestError) {
      const normalizedError = requestError as Error;

      if (normalizedError.name === 'AbortError') {
        updateMessage(threadId, assistantMessageId, (message) => {
          const hasText = message.content.trim().length > 0;
          return {
            ...message,
            content: hasText ? `${message.content}\n\n[Generation stopped by user.]` : 'Generation stopped by user.',
            isError: !hasText
          };
        });
      } else {
        updateMessage(threadId, assistantMessageId, (message) => {
          const hasText = message.content.trim().length > 0;
          return {
            ...message,
            content: hasText ? `${message.content}\n\n[Error: ${normalizedError.message}]` : normalizedError.message,
            isError: true
          };
        });
        setError(normalizedError.message);
      }
    } finally {
      if (activeQueryAbortRef.current === abortController) {
        activeQueryAbortRef.current = null;
      }

      setIsQuerying(false);
    }
  };

  const handleCancelQuery = () => {
    activeQueryAbortRef.current?.abort();
  };

  const handleRetryLast = async () => {
    if (!lastUserQuestion || isQuerying) {
      return;
    }

    await handleQuery(lastUserQuestion);
  };

  const handleRenameChat = (thread: ChatThread) => {
    if (typeof window === 'undefined') {
      return;
    }

    const input = window.prompt('Rename this chat', thread.title);
    if (input === null) {
      return;
    }

    const nextTitle = summarizeTitle(input);
    if (!nextTitle) {
      return;
    }

    setChatThreads((prev) =>
      prev.map((item) =>
        item.id === thread.id
          ? {
              ...item,
              title: nextTitle,
              updatedAt: new Date().toISOString()
            }
          : item
      )
    );
  };

  const handleDeleteChat = (thread: ChatThread) => {
    if (typeof window === 'undefined') {
      return;
    }

    const shouldDelete = window.confirm(`Delete chat "${thread.title}"? This cannot be undone.`);
    if (!shouldDelete) {
      return;
    }

    const remaining = chatThreads.filter((item) => item.id !== thread.id);
    setChatThreads(remaining);

    if (activeChatId === thread.id) {
      const fallback =
        sortThreadsByUpdate(remaining.filter((item) => item.repo === thread.repo))[0] ||
        sortThreadsByUpdate(remaining)[0] ||
        null;

      setActiveChatId(fallback ? fallback.id : null);

      if (fallback) {
        setSelectedRepo(fallback.repo);
      } else {
        setSelectedRepo('');
        setRepoInfo(null);
        setFiles([]);
        setIngestionSummary(null);
        setIngestionJob(null);
      }
    }
  };

  const handleExportActiveChat = () => {
    if (!activeChat || typeof window === 'undefined') {
      return;
    }

    const lines: string[] = [];
    lines.push(`# ${activeChat.title}`);
    lines.push('');
    lines.push(`- Repo: ${activeChat.repo}`);
    lines.push(`- Created: ${activeChat.createdAt}`);
    lines.push(`- Updated: ${activeChat.updatedAt}`);
    lines.push('');

    activeChat.messages.forEach((message) => {
      lines.push(`## ${message.role === 'user' ? 'User' : 'Assistant'} (${message.createdAt})`);
      lines.push('');
      lines.push(message.content);
      lines.push('');

      if (message.model) {
        lines.push(`Model: ${message.model}`);
        lines.push('');
      }
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    const objectUrl = window.URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = objectUrl;
    anchor.download = `${activeChat.repo.replace(/\//g, '_')}_${activeChat.id}.md`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.URL.revokeObjectURL(objectUrl);
  };

  const handleOpenChat = (thread: ChatThread) => {
    setActiveChatId(thread.id);
    setSelectedRepo(thread.repo);
    setError(null);

    if (repoInfo && repoInfo.fullName !== thread.repo) {
      setRepoInfo(null);
      setFiles([]);
      setIngestionSummary(null);
      setIngestionJob(null);
    }
  };

  const handleCreateNewChat = () => {
    if (!selectedRepo || isQuerying) {
      return;
    }

    createChatForRepo(selectedRepo);
  };

  return (
    <main className="min-h-screen pb-16">
      <div className="ambient-backdrop" />

      <div className="relative mx-auto max-w-7xl px-4 pt-10 sm:px-8 sm:pt-14">
        <header className="surface-card border-intense animate-rise">
          <div className="inline-flex items-center gap-3 rounded-full border border-slate-900/20 bg-white/70 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-slate-700">
            CodeGraph Sentinel
          </div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
            Enterprise Graph RAG Workspace
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-700 sm:text-base">
            Load a GitHub repository, ingest structure into Neo4j, and ask natural language questions with graph-aware answers.
            Your backend base URL is <span className="mono-text">{API_URL}</span>.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/65 px-4 py-3">
            {authUser ? (
              <>
                <div>
                  <p className="text-sm text-slate-700">
                    Signed in as <span className="font-semibold text-slate-900">{authUser.name}</span> ({authUser.email})
                  </p>
                  <p className="mt-1 text-xs uppercase tracking-[0.14em] text-slate-600">Role: {currentRole}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-slate-700 transition hover:bg-slate-50"
                >
                  Sign out
                </button>
              </>
            ) : (
              <p className="text-sm text-slate-700">Sign in to enable protected repo indexing and team-grade traces.</p>
            )}
          </div>
        </header>

        {!authUser || !authToken ? (
          <section className="mt-8">
            <article className="surface-card mx-auto max-w-2xl animate-rise" style={{ animationDelay: '100ms' }}>
              <h2 className="text-2xl font-semibold text-slate-900">Secure Sign In</h2>
              <p className="mt-2 text-sm text-slate-700">
                Authentication is now required for RAG queries, ingestion jobs, and evaluation runs.
              </p>

              <div className="mt-5 flex gap-2">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] transition ${
                    authMode === 'login'
                      ? 'border-cyan-600 bg-cyan-50 text-cyan-800'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] transition ${
                    authMode === 'register'
                      ? 'border-cyan-600 bg-cyan-50 text-cyan-800'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  Register
                </button>
              </div>

              <div className="mt-5 grid gap-3">
                {authMode === 'register' && (
                  <input
                    value={authName}
                    onChange={(event) => setAuthName(event.target.value)}
                    placeholder="Full name"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
                  />
                )}

                <input
                  value={authEmail}
                  onChange={(event) => setAuthEmail(event.target.value)}
                  placeholder="Email"
                  type="email"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
                />

                <input
                  value={authPassword}
                  onChange={(event) => setAuthPassword(event.target.value)}
                  placeholder="Password"
                  type="password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
                />

                <button
                  type="button"
                  onClick={handleAuthSubmit}
                  disabled={isAuthLoading}
                  className="inline-flex items-center justify-center rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-semibold tracking-wide text-white transition hover:bg-cyan-600 disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {isAuthLoading ? 'Working...' : authMode === 'login' ? 'Sign in' : 'Create account'}
                </button>

                {authError && (
                  <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
                    {authError}
                  </p>
                )}
              </div>
            </article>
          </section>
        ) : (
        <section className="mt-8 grid gap-6 lg:grid-cols-[1.08fr_0.92fr]">
          <div className="space-y-6">
            <article className="surface-card animate-rise" style={{ animationDelay: '90ms' }}>
              <h2 className="text-xl font-semibold text-slate-900">1. Load repository</h2>
              <p className="mt-2 text-sm text-slate-700">
                Enter any public repo. After metadata loads, ingestion runs automatically to build graph nodes and relationships.
              </p>
              <div className="mt-5">
                <RepoInput onSubmit={handleLoadRepo} loading={isLoadingRepo || isIngesting} />
              </div>

              {(isLoadingRepo || isIngesting) && (
                <div className="mt-4 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2">
                  <p className="text-sm font-medium text-cyan-800">
                    {isLoadingRepo ? 'Fetching repository metadata...' : 'Building graph in Neo4j...'}
                  </p>

                  {isIngesting && ingestionJob && (
                    <p className="mt-1 text-xs text-cyan-700">
                      Job {ingestionJob.status} • {ingestionJob.progress.completedFiles}/{ingestionJob.progress.totalFiles || '?'} files •
                      {' '}
                      {ingestionJob.progress.message}
                    </p>
                  )}
                </div>
              )}

              {error && (
                <p className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {error}
                </p>
              )}
            </article>

            {repoInfo && (
              <article className="surface-card animate-rise" style={{ animationDelay: '150ms' }}>
                <h3 className="text-lg font-semibold text-slate-900">Repository snapshot</h3>
                <p className="mt-1 text-sm text-slate-700">{repoInfo.fullName}</p>
                <p className="mt-4 text-sm text-slate-700">
                  {repoInfo.description || 'No description available for this repository.'}
                </p>

                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="stat-chip">
                    <span>Language</span>
                    <strong>{repoInfo.language || 'N/A'}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Stars</span>
                    <strong>{formatNumber(repoInfo.stars)}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Forks</span>
                    <strong>{formatNumber(repoInfo.forks)}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Branch</span>
                    <strong>{repoInfo.defaultBranch}</strong>
                  </div>
                </div>

                {topFiles.length > 0 && (
                  <div className="mt-5 rounded-xl border border-slate-900/10 bg-white/70 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-700">Top discovered files</p>
                    <ul className="mt-3 space-y-2 text-sm text-slate-700">
                      {topFiles.map((file) => (
                        <li key={file.path} className="flex items-center justify-between gap-3">
                          <span className="truncate">{file.path}</span>
                          <span className="mono-text text-xs text-slate-600">{formatBytes(file.size)}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </article>
            )}

            {ingestionSummary && (
              <article className="surface-card animate-rise" style={{ animationDelay: '200ms' }}>
                <h3 className="text-lg font-semibold text-slate-900">Graph ingestion summary</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="stat-chip">
                    <span>Discovered files</span>
                    <strong>{ingestionSummary.discoveredFiles}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Processed files</span>
                    <strong>{ingestionSummary.processedFiles}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Functions</span>
                    <strong>{ingestionSummary.entities.functions}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Classes</span>
                    <strong>{ingestionSummary.entities.classes}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Failed files</span>
                    <strong>{ingestionSummary.failedFiles}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>Calls</span>
                    <strong>{ingestionSummary.entities.calls || 0}</strong>
                  </div>

                  {typeof ingestionSummary.notebookFiles === 'number' && (
                    <div className="stat-chip">
                      <span>Notebook files</span>
                      <strong>{ingestionSummary.notebookFiles}</strong>
                    </div>
                  )}
                </div>
              </article>
            )}

            <article className="surface-card animate-rise" style={{ animationDelay: '240ms' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-semibold text-slate-900">Evaluation dashboard</h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleAddEvaluationCase}
                    disabled={!canRunEvaluation}
                    className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Add case
                  </button>
                  <button
                    type="button"
                    onClick={handleRunEvaluation}
                    disabled={!selectedRepo || isEvalRunning || !canRunEvaluation}
                    className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-semibold tracking-wide text-white transition hover:bg-cyan-600 disabled:cursor-not-allowed disabled:bg-slate-400"
                  >
                    {isEvalRunning ? 'Running...' : 'Run suite'}
                  </button>
                </div>
              </div>

              <p className="mt-2 text-sm text-slate-700">
                Track groundedness with benchmark cases, confidence trends, and pass rate over time.
              </p>

              {isEvalLoading && <p className="mt-3 text-sm text-cyan-800">Loading evaluation data...</p>}

              {evalError && (
                <p className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
                  {evalError}
                </p>
              )}

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="stat-chip">
                  <span>Cases</span>
                  <strong>{evalCases.length}</strong>
                </div>
                <div className="stat-chip">
                  <span>Recorded runs</span>
                  <strong>{evalRuns.length}</strong>
                </div>
              </div>

              {evalRuns.length > 0 && (
                <div className="mt-4 rounded-xl border border-slate-900/10 bg-white/70 p-4">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-700">Latest run</p>
                  <p className="mt-2 text-sm text-slate-800">
                    Repo <span className="font-semibold">{evalRuns[0].repo}</span> • {formatTime(evalRuns[0].createdAt)}
                  </p>

                  <div className="mt-3 grid gap-2 sm:grid-cols-3">
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                      Pass rate: <span className="font-semibold">{Math.round(evalRuns[0].summary.passRate * 100)}%</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                      Avg confidence: <span className="font-semibold">{evalRuns[0].summary.avgConfidence}%</span>
                    </div>
                    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
                      Avg latency: <span className="font-semibold">{evalRuns[0].summary.avgLatencyMs}ms</span>
                    </div>
                  </div>

                  <div className="mt-3 space-y-2">
                    {evalRuns[0].results.slice(0, 6).map((result) => (
                      <div
                        key={`${evalRuns[0].id}_${result.caseId}`}
                        className={`rounded-lg border px-3 py-2 ${
                          result.passed ? 'border-emerald-300 bg-emerald-50' : 'border-red-300 bg-red-50'
                        }`}
                      >
                        <p className="text-sm font-semibold text-slate-900">{result.name}</p>
                        <p className="mt-1 text-xs text-slate-700">
                          passed={result.passed ? 'yes' : 'no'} • confidence={result.confidenceScore}% • citations={result.citationCount}
                          {typeof result.keywordHitRate === 'number' ? ` • keyword hit=${Math.round(result.keywordHitRate * 100)}%` : ''}
                        </p>
                        {result.error && <p className="mt-1 text-xs text-red-700">{result.error}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          </div>

          <div className="space-y-6 lg:sticky lg:top-8 lg:h-fit">
            <article className="surface-card animate-rise" style={{ animationDelay: '110ms' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold text-slate-900">Previous chats</h2>
                <button
                  type="button"
                  onClick={handleExportActiveChat}
                  disabled={!activeChat}
                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Export active
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                Open any earlier conversation instantly.
              </p>

              <input
                value={chatSearch}
                onChange={(event) => setChatSearch(event.target.value)}
                placeholder="Search title, repo, or messages"
                className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
              />

              {filteredThreads.length > 0 ? (
                <div className="mt-4 space-y-2">
                  {filteredThreads.slice(0, 20).map((thread) => {
                    const isActive = thread.id === activeChatId;

                    return (
                      <div
                        key={thread.id}
                        className={`w-full rounded-lg border px-3 py-2 text-left transition ${
                          isActive
                            ? 'border-cyan-600 bg-cyan-50'
                            : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        <button type="button" onClick={() => handleOpenChat(thread)} className="w-full text-left">
                          <p className="truncate text-sm font-semibold text-slate-900">{thread.title}</p>
                          <p className="mt-1 truncate text-xs text-slate-600">{thread.repo}</p>
                          <p className="mt-1 text-xs text-slate-500">
                            {thread.messages.length} messages • {formatTime(thread.updatedAt)}
                          </p>
                        </button>

                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => handleRenameChat(thread)}
                            className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                          >
                            Rename
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteChat(thread)}
                            className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="mt-3 text-sm text-slate-600">No matching chats found.</p>
              )}
            </article>

            <article className="surface-card animate-rise" style={{ animationDelay: '120ms' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold text-slate-900">2. Ask graph-aware questions</h2>
                <button
                  type="button"
                  onClick={handleCreateNewChat}
                  disabled={!selectedRepo || isQuerying}
                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  New chat
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                Query the ingested repository with Groq using graph context from Neo4j.
              </p>

              {selectedRepo ? (
                <div className="mt-5">
                  <QueryInput
                    repoName={selectedRepo}
                    onQuery={handleQuery}
                    loading={isQuerying}
                    canRetry={Boolean(lastUserQuestion)}
                    onRetry={handleRetryLast}
                    onCancel={handleCancelQuery}
                  />

                  <div className="mt-5 rounded-xl border border-slate-900/10 bg-white/70 p-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-700">
                      Chats for {selectedRepo}
                    </p>
                    {repoThreads.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {repoThreads.map((thread) => {
                          const isActive = thread.id === activeChatId;
                          return (
                            <button
                              type="button"
                              key={thread.id}
                              onClick={() => setActiveChatId(thread.id)}
                              className={`w-full rounded-lg border px-3 py-2 text-left transition ${
                                isActive
                                  ? 'border-cyan-600 bg-cyan-50'
                                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                              }`}
                            >
                              <p className="truncate text-sm font-semibold text-slate-900">{thread.title}</p>
                              <p className="mt-1 text-xs text-slate-600">
                                {thread.messages.length} messages • {formatTime(thread.updatedAt)}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <p className="mt-2 text-sm text-slate-600">No chats yet for this repository.</p>
                    )}
                  </div>
                </div>
              ) : (
                <p className="mt-5 rounded-xl border border-dashed border-slate-400/80 bg-slate-100/60 px-4 py-3 text-sm text-slate-700">
                  Load a repository first to enable question answering.
                </p>
              )}
            </article>

            {selectedRepo && activeChat ? (
              <article className="surface-card animate-rise" style={{ animationDelay: '220ms' }}>
                <h3 className="text-lg font-semibold text-slate-900">3. Conversation</h3>
                <p className="mt-1 text-xs text-slate-600">{activeChat.title}</p>

                {activeChat.messages.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {activeChat.messages.map((message) => {
                      const isUser = message.role === 'user';
                      const messageClasses = isUser
                        ? 'ml-8 border-cyan-600 bg-cyan-50'
                        : message.isError
                          ? 'mr-8 border-red-300 bg-red-50'
                          : 'mr-8 border-slate-200 bg-white';

                      return (
                        <div key={message.id} className={`rounded-xl border p-3 ${messageClasses}`}>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
                              {isUser ? 'You' : message.isError ? 'Assistant (error)' : 'Assistant'}
                            </p>
                            <p className="text-xs text-slate-500">{formatTime(message.createdAt)}</p>
                          </div>

                          <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-800">{message.content}</p>

                          {!isUser && message.confidence && !message.isError && (
                            <div
                              className={`mt-2 inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.1em] ${getConfidenceBadgeClass(
                                message.confidence.level
                              )}`}
                            >
                              Confidence {message.confidence.level} ({message.confidence.score}%)
                            </div>
                          )}

                          {!isUser && message.model && (
                            <p className="mt-2 text-xs uppercase tracking-[0.14em] text-slate-500">Model: {message.model}</p>
                          )}

                          {!isUser && message.retrievalDiagnostics && !message.isError && (
                            <p className="mt-2 text-xs text-slate-600">
                              Retrieval: {message.retrievalDiagnostics.rankedCount}/{message.retrievalDiagnostics.totalCandidates}
                              {' '}
                              ranked blocks
                              {typeof message.retrievalDiagnostics.topScore === 'number'
                                ? ` • top score ${message.retrievalDiagnostics.topScore.toFixed(2)}`
                                : ''}
                            </p>
                          )}

                          {!isUser && message.citations && message.citations.length > 0 && !message.isError && (
                            <details className="mt-3 rounded-lg border border-slate-900/10 bg-slate-50 p-2">
                              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.14em] text-slate-700">
                                Top citations
                              </summary>
                              <div className="mt-2 space-y-2">
                                {message.citations.map((citation) => (
                                  <div key={`${message.id}_${citation.rank}`} className="rounded-md border border-slate-200 bg-white p-2">
                                    <p className="text-xs font-semibold text-slate-800">
                                      [{citation.rank}] {citation.title}
                                    </p>
                                    <p className="mt-1 text-xs text-slate-600">
                                      kind={citation.kind} • score={citation.score.toFixed(2)}
                                      {citation.path ? ` • ${citation.path}` : ''}
                                    </p>
                                    <pre className="mt-2 max-h-40 overflow-auto rounded bg-slate-950/90 p-2 text-xs text-slate-100">
                                      {citation.preview}
                                    </pre>
                                  </div>
                                ))}
                              </div>
                            </details>
                          )}

                          {!isUser && message.graphContext && !message.isError && (
                            <details className="mt-3 rounded-lg border border-slate-900/10 bg-slate-50 p-2">
                              <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.14em] text-slate-700">
                                Context used
                              </summary>
                              <pre className="mt-2 max-h-64 overflow-auto rounded bg-slate-950/90 p-3 text-xs text-slate-100">
                                {message.graphContext}
                              </pre>
                            </details>
                          )}
                        </div>
                      );
                    })}

                    {isQuerying && (
                      <div className="mr-8 rounded-xl border border-amber-200 bg-amber-50 p-3">
                        <p className="text-sm text-amber-800">Assistant is analyzing your question...</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-700">No messages in this chat yet. Ask your first question.</p>
                )}
              </article>
            ) : (
              <article className="surface-card animate-rise" style={{ animationDelay: '220ms' }}>
                <h3 className="text-lg font-semibold text-slate-900">Result panel</h3>
                <p className="mt-2 text-sm text-slate-700">
                  Load a repository and start a chat to see your conversation history here.
                </p>
              </article>
            )}
          </div>
        </section>
        )}
      </div>
    </main>
  );
}
