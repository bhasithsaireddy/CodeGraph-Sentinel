'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import ChatHistory from './components/ChatHistory';
import EvalDashboard from './components/EvalDashboard';
import QueryInput from './components/QueryInput';
import RepoInput from './components/RepoInput';
import ResponseRenderer from './components/ResponseRenderer';
import TranslatedText from './components/TranslatedText';
import { DEFAULT_LANGUAGE_CODE, LANGUAGE_OPTIONS } from './lib/languages';
import { translateTexts } from './lib/translation';

const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';
const CHAT_STORAGE_KEY = 'codegraph.chatState.v1';
const AUTH_TOKEN_STORAGE_KEY = 'codegraph.auth.token.v1';
const AUTH_USER_STORAGE_KEY = 'codegraph.auth.user.v1';
const LANGUAGE_STORAGE_KEY = 'codegraph.ui.language.v1';
const MAX_MESSAGES_PER_CHAT = 50;
const INGESTION_POLL_MS = 1400;
const INGESTION_TIMEOUT_MS = 12 * 60 * 1000;

const UI_COPY = {
  appBadge: 'CodeGraph Sentinel',
  appTitle: 'Enterprise Graph RAG Workspace',
  appDescription:
    'Load a GitHub repository, ingest structure into Neo4j, and ask natural language questions with graph-aware answers.',
  backendUrlLabel: 'Your backend base URL is',
  signedInAs: 'Signed in as',
  roleLabel: 'Role',
  signOut: 'Sign out',
  signInPrompt: 'Sign in to enable protected repo indexing and team-grade traces.',
  secureSignIn: 'Secure Sign In',
  authDescription: 'Authentication is now required for RAG queries, ingestion jobs, and evaluation runs.',
  login: 'Login',
  register: 'Register',
  fullNamePlaceholder: 'Full name',
  emailPlaceholder: 'Email',
  passwordPlaceholder: 'Password',
  signIn: 'Sign in',
  createAccount: 'Create account',
  working: 'Working...',
  languageSelector: 'Language',
  languageHelper: 'Switch the workspace between English and supported Indian languages.',
  loadRepositoryTitle: '1. Load repository',
  loadRepositoryDescription:
    'Enter any public repo. After metadata loads, ingestion runs automatically to build graph nodes and relationships.',
  ownerLabel: 'Repository Owner',
  repoLabel: 'Repository Name',
  ownerPlaceholder: 'facebook',
  repoPlaceholder: 'react',
  loadRepositoryButton: 'Load repository',
  loadingRepositoryButton: 'Loading repository...',
  fetchingRepo: 'Fetching repository metadata...',
  buildingGraph: 'Building graph in Neo4j...',
  viewerCannotIngest: 'Viewer role can load repository metadata but cannot run ingestion jobs.',
  repositorySnapshot: 'Repository snapshot',
  noDescription: 'No description available for this repository.',
  languageStat: 'Language',
  starsStat: 'Stars',
  forksStat: 'Forks',
  branchStat: 'Branch',
  topDiscoveredFiles: 'Top discovered files',
  graphIngestionSummary: 'Graph ingestion summary',
  discoveredFiles: 'Discovered files',
  processedFiles: 'Processed files',
  functionsStat: 'Functions',
  classesStat: 'Classes',
  failedFiles: 'Failed files',
  callsStat: 'Calls',
  notebookFiles: 'Notebook files',
  previousChats: 'Previous chats',
  exportActive: 'Export active',
  previousChatsDescription: 'Open any earlier conversation instantly.',
  searchChatsPlaceholder: 'Search title, repo, or messages',
  savedConversations: 'Saved conversations',
  noMatchingChats: 'No matching chats found.',
  renameLabel: 'Rename',
  deleteLabel: 'Delete',
  messagesLabel: 'messages',
  askQuestionsTitle: '2. Ask graph-aware questions',
  newChat: 'New chat',
  askQuestionsDescription: 'Query the ingested repository with Groq using graph context from Neo4j.',
  chatsForPrefix: 'Chats for',
  noChatsForRepo: 'No chats yet for this repository.',
  loadRepoToQuery: 'Load a repository first to enable question answering.',
  askAboutPrefix: 'Ask about',
  queryPlaceholder: 'Example: Which files define the most classes and functions?',
  askQuestion: 'Ask question',
  analyzing: 'Analyzing...',
  retryLast: 'Retry last',
  stop: 'Stop',
  conversationTitle: '3. Conversation',
  noMessagesYet: 'No messages in this chat yet. Ask your first question.',
  resultPanel: 'Result panel',
  resultPanelDescription: 'Load a repository and start a chat to see your conversation history here.',
  assistantThinking: 'Assistant is analyzing your question...',
  youLabel: 'You',
  assistantLabel: 'Assistant',
  assistantErrorLabel: 'Assistant (error)',
  confidenceLabel: 'Confidence',
  modelLabel: 'Model',
  retrievalLabel: 'Retrieval',
  topScoreLabel: 'top score',
  topCitationsLabel: 'Top citations',
  contextUsedLabel: 'Context used',
  evaluationTitle: 'Evaluation dashboard',
  addCase: 'Add case',
  runSuite: 'Run suite',
  running: 'Running...',
  evaluationDescription: 'Track groundedness with benchmark cases, confidence trends, and pass rate over time.',
  loadingEvaluation: 'Loading evaluation data...',
  casesLabel: 'Cases',
  recordedRuns: 'Recorded runs',
  latestRun: 'Latest run',
  repoShortLabel: 'Repo',
  passRateLabel: 'Pass rate',
  avgConfidenceLabel: 'Avg confidence',
  avgLatencyLabel: 'Avg latency',
  passedLabel: 'passed',
  yesLabel: 'yes',
  noLabel: 'no',
  citationsLabel: 'citations',
  keywordHitLabel: 'keyword hit',
  generationStopped: 'Generation stopped by user.',
  signInToContinue: 'Please sign in to continue.',
  signInToQuery: 'Please sign in to query repositories.',
  evalViewerDenied: 'Viewer role cannot run evaluation suites. Ask an admin/member account.',
  evalCaseViewerDenied: 'Viewer role cannot create evaluation cases.'
} as const;

type UiCopyKey = keyof typeof UI_COPY;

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
  languageCode?: string;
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
  languageCode?: string;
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
  languageCode?: string;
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

async function postJson<T>(url: string, payload: unknown, signal?: AbortSignal): Promise<T> {
  return postJsonWithToken<T>(url, payload, undefined, signal);
}

async function postJsonWithToken<T>(url: string, payload: unknown, token?: string, signal?: AbortSignal): Promise<T> {
  const headers: HeadersInit = {
    'Content-Type': 'application/json'
  };

  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  return requestJson<T>(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal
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
  payload: { question: string; repo: string; languageCode?: string },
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
  const [selectedLanguageCode, setSelectedLanguageCode] = useState(DEFAULT_LANGUAGE_CODE);
  const [uiText, setUiText] = useState<Record<UiCopyKey, string>>(UI_COPY);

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
  const t = (key: UiCopyKey) => uiText[key] || UI_COPY[key];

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

    const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (stored && LANGUAGE_OPTIONS.some((item) => item.code === stored)) {
      setSelectedLanguageCode(stored);
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, selectedLanguageCode);
  }, [selectedLanguageCode]);

  useEffect(() => {
    let cancelled = false;

    async function loadUiTranslations() {
      if (selectedLanguageCode === DEFAULT_LANGUAGE_CODE) {
        setUiText(UI_COPY);
        return;
      }

      try {
        const translated = await translateTexts(
          Object.values(UI_COPY),
          DEFAULT_LANGUAGE_CODE,
          selectedLanguageCode
        );

        if (cancelled) {
          return;
        }

        const nextEntries = Object.keys(UI_COPY).map((key, index) => [key, translated[index] || Object.values(UI_COPY)[index]]);
        setUiText(Object.fromEntries(nextEntries) as Record<UiCopyKey, string>);
      } catch {
        if (!cancelled) {
          setUiText(UI_COPY);
        }
      }
    }

    void loadUiTranslations();

    return () => {
      cancelled = true;
    };
  }, [selectedLanguageCode]);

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
      throw new Error(t('signInToContinue'));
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
      setEvalError(t('evalViewerDenied'));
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
      setEvalError(t('evalCaseViewerDenied'));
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
      languageCode: selectedLanguageCode,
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
          languageCode: message.role === 'user' ? message.languageCode : thread.languageCode,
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
        setError(t('viewerCannotIngest'));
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
      setError(t('signInToQuery'));
      return;
    }

    setError(null);
    const threadId = ensureActiveChatForRepo(selectedRepo);
    const userMessage: ChatMessage = {
      id: createId('msg_user'),
      role: 'user',
      content: question,
      createdAt: new Date().toISOString(),
      languageCode: selectedLanguageCode
    };
    appendMessage(threadId, userMessage);

    const assistantMessageId = createId('msg_assistant');
    appendMessage(threadId, {
      id: assistantMessageId,
      role: 'assistant',
      content: '',
      createdAt: new Date().toISOString(),
      sourceQuestion: question,
      languageCode: selectedLanguageCode
    });

    const abortController = new AbortController();
    activeQueryAbortRef.current = abortController;
    let finalPayload: RagResponse | null = null;

    setIsQuerying(true);
    try {
      if (selectedLanguageCode === DEFAULT_LANGUAGE_CODE) {
        await streamRagQuery(
          {
            question,
            repo: selectedRepo,
            languageCode: selectedLanguageCode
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
      } else {
        finalPayload = await postJsonWithToken<RagResponse>(`${API_URL}/api/rag/query`, {
          question,
          repo: selectedRepo,
          languageCode: selectedLanguageCode
        }, authToken, abortController.signal);
      }

      if (finalPayload) {
        updateMessage(threadId, assistantMessageId, (message) => ({
          ...message,
          content: finalPayload?.answer || message.content,
          languageCode: finalPayload?.languageCode || selectedLanguageCode,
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
          languageCode: selectedLanguageCode,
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
            content: hasText ? `${message.content}\n\n[${t('generationStopped')}]` : t('generationStopped'),
            isError: !hasText
          };
        });
      } else {
        updateMessage(threadId, assistantMessageId, (message) => {
          const hasText = message.content.trim().length > 0;
          return {
            ...message,
            content: hasText ? `${message.content}\n\n[Error: ${normalizedError.message}]` : normalizedError.message,
            languageCode: DEFAULT_LANGUAGE_CODE,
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
              languageCode: selectedLanguageCode,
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
            {t('appBadge')}
          </div>
          <h1 className="mt-5 text-4xl font-semibold tracking-tight text-slate-900 sm:text-5xl">
            {t('appTitle')}
          </h1>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-slate-700 sm:text-base">
            {t('appDescription')} {t('backendUrlLabel')} <span className="mono-text">{API_URL}</span>.
          </p>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-900/10 bg-white/65 px-4 py-3">
            {authUser ? (
              <>
                <div>
                  <p className="text-sm text-slate-700">
                    {t('signedInAs')} <span className="font-semibold text-slate-900">{authUser.name}</span> ({authUser.email})
                  </p>
                  <p className="mt-1 text-xs uppercase tracking-[0.14em] text-slate-600">{t('roleLabel')}: {currentRole}</p>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-slate-700 transition hover:bg-slate-50"
                >
                  {t('signOut')}
                </button>
              </>
            ) : (
              <p className="text-sm text-slate-700">{t('signInPrompt')}</p>
            )}
          </div>
          <div className="mt-4 rounded-xl border border-slate-900/10 bg-white/65 px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">{t('languageSelector')}</p>
                <p className="mt-1 text-xs text-slate-600">{t('languageHelper')}</p>
              </div>
              <select
                value={selectedLanguageCode}
                onChange={(event) => setSelectedLanguageCode(event.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
              >
                {LANGUAGE_OPTIONS.map((language) => (
                  <option key={language.code} value={language.code}>
                    {language.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </header>

        {!authUser || !authToken ? (
          <section className="mt-8">
            <article className="surface-card mx-auto max-w-2xl animate-rise" style={{ animationDelay: '100ms' }}>
              <h2 className="text-2xl font-semibold text-slate-900">{t('secureSignIn')}</h2>
              <p className="mt-2 text-sm text-slate-700">
                {t('authDescription')}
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
                  {t('login')}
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
                  {t('register')}
                </button>
              </div>

              <div className="mt-5 grid gap-3">
                {authMode === 'register' && (
                  <input
                    value={authName}
                    onChange={(event) => setAuthName(event.target.value)}
                    placeholder={t('fullNamePlaceholder')}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
                  />
                )}

                <input
                  value={authEmail}
                  onChange={(event) => setAuthEmail(event.target.value)}
                  placeholder={t('emailPlaceholder')}
                  type="email"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
                />

                <input
                  value={authPassword}
                  onChange={(event) => setAuthPassword(event.target.value)}
                  placeholder={t('passwordPlaceholder')}
                  type="password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
                />

                <button
                  type="button"
                  onClick={handleAuthSubmit}
                  disabled={isAuthLoading}
                  className="inline-flex items-center justify-center rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-semibold tracking-wide text-white transition hover:bg-cyan-600 disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {isAuthLoading ? t('working') : authMode === 'login' ? t('signIn') : t('createAccount')}
                </button>

                {authError && (
                  <TranslatedText
                    text={authError}
                    sourceLanguageCode="en-IN"
                    targetLanguageCode={selectedLanguageCode}
                    as="p"
                    className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700"
                  />
                )}
              </div>
            </article>
          </section>
        ) : (
        <section className="mt-8 grid gap-6 lg:grid-cols-[1.08fr_0.92fr]">
          <div className="space-y-6">
            <article className="surface-card animate-rise" style={{ animationDelay: '90ms' }}>
              <h2 className="text-xl font-semibold text-slate-900">{t('loadRepositoryTitle')}</h2>
              <p className="mt-2 text-sm text-slate-700">
                {t('loadRepositoryDescription')}
              </p>
              <div className="mt-5">
                <RepoInput
                  onSubmit={handleLoadRepo}
                  loading={isLoadingRepo || isIngesting}
                  ownerLabel={t('ownerLabel')}
                  repoLabel={t('repoLabel')}
                  ownerPlaceholder={t('ownerPlaceholder')}
                  repoPlaceholder={t('repoPlaceholder')}
                  buttonText={t('loadRepositoryButton')}
                  loadingText={t('loadingRepositoryButton')}
                />
              </div>

              {(isLoadingRepo || isIngesting) && (
                <div className="mt-4 rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2">
                  <p className="text-sm font-medium text-cyan-800">
                    {isLoadingRepo ? t('fetchingRepo') : t('buildingGraph')}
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
                <TranslatedText
                  text={error}
                  sourceLanguageCode="en-IN"
                  targetLanguageCode={selectedLanguageCode}
                  as="p"
                  className="mt-4 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700"
                />
              )}
            </article>

            {repoInfo && (
              <article className="surface-card animate-rise" style={{ animationDelay: '150ms' }}>
                <h3 className="text-lg font-semibold text-slate-900">{t('repositorySnapshot')}</h3>
                <p className="mt-1 text-sm text-slate-700">{repoInfo.fullName}</p>
                <TranslatedText
                  text={repoInfo.description || t('noDescription')}
                  sourceLanguageCode="en-IN"
                  targetLanguageCode={selectedLanguageCode}
                  as="p"
                  className="mt-4 text-sm text-slate-700"
                />

                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="stat-chip">
                    <span>{t('languageStat')}</span>
                    <strong>{repoInfo.language || 'N/A'}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('starsStat')}</span>
                    <strong>{formatNumber(repoInfo.stars)}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('forksStat')}</span>
                    <strong>{formatNumber(repoInfo.forks)}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('branchStat')}</span>
                    <strong>{repoInfo.defaultBranch}</strong>
                  </div>
                </div>

                {topFiles.length > 0 && (
                  <div className="mt-5 rounded-xl border border-slate-900/10 bg-white/70 p-4">
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-700">{t('topDiscoveredFiles')}</p>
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
                <h3 className="text-lg font-semibold text-slate-900">{t('graphIngestionSummary')}</h3>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="stat-chip">
                    <span>{t('discoveredFiles')}</span>
                    <strong>{ingestionSummary.discoveredFiles}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('processedFiles')}</span>
                    <strong>{ingestionSummary.processedFiles}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('functionsStat')}</span>
                    <strong>{ingestionSummary.entities.functions}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('classesStat')}</span>
                    <strong>{ingestionSummary.entities.classes}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('failedFiles')}</span>
                    <strong>{ingestionSummary.failedFiles}</strong>
                  </div>
                  <div className="stat-chip">
                    <span>{t('callsStat')}</span>
                    <strong>{ingestionSummary.entities.calls || 0}</strong>
                  </div>

                  {typeof ingestionSummary.notebookFiles === 'number' && (
                    <div className="stat-chip">
                      <span>{t('notebookFiles')}</span>
                      <strong>{ingestionSummary.notebookFiles}</strong>
                    </div>
                  )}
                </div>
              </article>
            )}

            <EvalDashboard
              canRunEvaluation={canRunEvaluation}
              selectedRepo={selectedRepo}
              isEvalLoading={isEvalLoading}
              isEvalRunning={isEvalRunning}
              evalCases={evalCases}
              evalRuns={evalRuns}
              evalError={evalError}
              formatTime={formatTime}
              onAddCase={handleAddEvaluationCase}
              onRunSuite={handleRunEvaluation}
              targetLanguageCode={selectedLanguageCode}
              titleLabel={t('evaluationTitle')}
              addCaseLabel={t('addCase')}
              runSuiteLabel={t('runSuite')}
              runningLabel={t('running')}
              descriptionLabel={t('evaluationDescription')}
              loadingLabel={t('loadingEvaluation')}
              casesLabel={t('casesLabel')}
              runsLabel={t('recordedRuns')}
              latestRunLabel={t('latestRun')}
              repoLabel={t('repoShortLabel')}
              passRateLabel={t('passRateLabel')}
              avgConfidenceLabel={t('avgConfidenceLabel')}
              avgLatencyLabel={t('avgLatencyLabel')}
              confidenceLabel={t('confidenceLabel')}
              passedLabel={t('passedLabel')}
              yesLabel={t('yesLabel')}
              noLabel={t('noLabel')}
              citationsLabel={t('citationsLabel')}
              keywordHitLabel={t('keywordHitLabel')}
            />
          </div>

          <div className="space-y-6 lg:sticky lg:top-8 lg:h-fit">
            <article className="surface-card animate-rise" style={{ animationDelay: '110ms' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold text-slate-900">{t('previousChats')}</h2>
                <button
                  type="button"
                  onClick={handleExportActiveChat}
                  disabled={!activeChat}
                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('exportActive')}
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                {t('previousChatsDescription')}
              </p>

              <input
                value={chatSearch}
                onChange={(event) => setChatSearch(event.target.value)}
                placeholder={t('searchChatsPlaceholder')}
                className="mt-3 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none transition focus:border-cyan-600 focus:ring-2 focus:ring-cyan-200"
              />

              <ChatHistory
                title={t('savedConversations')}
                threads={filteredThreads.slice(0, 20)}
                activeChatId={activeChatId}
                formatTime={formatTime}
                onOpen={handleOpenChat}
                onRename={handleRenameChat}
                onDelete={handleDeleteChat}
                emptyMessage={t('noMatchingChats')}
                targetLanguageCode={selectedLanguageCode}
                renameLabel={t('renameLabel')}
                deleteLabel={t('deleteLabel')}
                messagesLabel={t('messagesLabel')}
              />
            </article>

            <article className="surface-card animate-rise" style={{ animationDelay: '120ms' }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xl font-semibold text-slate-900">{t('askQuestionsTitle')}</h2>
                <button
                  type="button"
                  onClick={handleCreateNewChat}
                  disabled={!selectedRepo || isQuerying}
                  className="inline-flex items-center rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {t('newChat')}
                </button>
              </div>
              <p className="mt-2 text-sm text-slate-700">
                {t('askQuestionsDescription')}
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
                    labelPrefix={t('askAboutPrefix')}
                    placeholder={t('queryPlaceholder')}
                    askButtonText={t('askQuestion')}
                    loadingText={t('analyzing')}
                    retryText={t('retryLast')}
                    stopText={t('stop')}
                  />

                  <ChatHistory
                    title={`${t('chatsForPrefix')} ${selectedRepo}`}
                    threads={repoThreads}
                    activeChatId={activeChatId}
                    formatTime={formatTime}
                    onOpen={(thread) => setActiveChatId(thread.id)}
                    emptyMessage={t('noChatsForRepo')}
                    targetLanguageCode={selectedLanguageCode}
                    messagesLabel={t('messagesLabel')}
                  />
                </div>
              ) : (
                <p className="mt-5 rounded-xl border border-dashed border-slate-400/80 bg-slate-100/60 px-4 py-3 text-sm text-slate-700">
                  {t('loadRepoToQuery')}
                </p>
              )}
            </article>

            {selectedRepo && activeChat ? (
              <article className="surface-card animate-rise" style={{ animationDelay: '220ms' }}>
                <h3 className="text-lg font-semibold text-slate-900">{t('conversationTitle')}</h3>
                <TranslatedText
                  text={activeChat.title}
                  sourceLanguageCode={activeChat.languageCode || 'en-IN'}
                  targetLanguageCode={selectedLanguageCode}
                  as="p"
                  className="mt-1 text-xs text-slate-600"
                />

                {activeChat.messages.length > 0 ? (
                  <div className="mt-4 space-y-3">
                    {activeChat.messages.map((message) => (
                      <ResponseRenderer
                        key={message.id}
                        message={message}
                        formatTime={formatTime}
                        getConfidenceBadgeClass={getConfidenceBadgeClass}
                        targetLanguageCode={selectedLanguageCode}
                        youLabel={t('youLabel')}
                        assistantLabel={t('assistantLabel')}
                        assistantErrorLabel={t('assistantErrorLabel')}
                        confidenceLabel={t('confidenceLabel')}
                        modelLabel={t('modelLabel')}
                        retrievalLabel={t('retrievalLabel')}
                        topScoreLabel={t('topScoreLabel')}
                        topCitationsLabel={t('topCitationsLabel')}
                        contextUsedLabel={t('contextUsedLabel')}
                      />
                    ))}

                    {isQuerying && (
                      <div className="mr-8 rounded-xl border border-amber-200 bg-amber-50 p-3">
                        <p className="text-sm text-amber-800">{t('assistantThinking')}</p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-700">{t('noMessagesYet')}</p>
                )}
              </article>
            ) : (
              <article className="surface-card animate-rise" style={{ animationDelay: '220ms' }}>
                <h3 className="text-lg font-semibold text-slate-900">{t('resultPanel')}</h3>
                <p className="mt-2 text-sm text-slate-700">
                  {t('resultPanelDescription')}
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

