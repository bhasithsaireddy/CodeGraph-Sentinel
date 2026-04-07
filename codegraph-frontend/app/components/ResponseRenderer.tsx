'use client';

import TranslatedText from './TranslatedText';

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

type RetrievalDiagnostics = {
  totalCandidates: number;
  rankedCount: number;
  rankedKinds: string[];
  topScore?: number;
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
  retrievalDiagnostics?: RetrievalDiagnostics;
  isError?: boolean;
};

type ResponseRendererProps = {
  message: ChatMessage;
  formatTime: (iso: string) => string;
  getConfidenceBadgeClass: (level: ConfidenceInfo['level']) => string;
  targetLanguageCode: string;
  youLabel: string;
  assistantLabel: string;
  assistantErrorLabel: string;
  confidenceLabel: string;
  modelLabel: string;
  retrievalLabel: string;
  topScoreLabel: string;
  topCitationsLabel: string;
  contextUsedLabel: string;
};

export default function ResponseRenderer({
  message,
  formatTime,
  getConfidenceBadgeClass,
  targetLanguageCode,
  youLabel,
  assistantLabel,
  assistantErrorLabel,
  confidenceLabel,
  modelLabel,
  retrievalLabel,
  topScoreLabel,
  topCitationsLabel,
  contextUsedLabel
}: ResponseRendererProps) {
  const isUser = message.role === 'user';
  const messageClasses = isUser
    ? 'ml-8 border-cyan-600 bg-cyan-50'
    : message.isError
      ? 'mr-8 border-red-300 bg-red-50'
      : 'mr-8 border-slate-200 bg-white';

  return (
    <div className={`rounded-xl border p-3 ${messageClasses}`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-600">
          {isUser ? youLabel : message.isError ? assistantErrorLabel : assistantLabel}
        </p>
        <p className="text-xs text-slate-500">{formatTime(message.createdAt)}</p>
      </div>

      <TranslatedText
        text={message.content}
        sourceLanguageCode={message.languageCode || 'en-IN'}
        targetLanguageCode={targetLanguageCode}
        as="p"
        className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-800"
      />

      {!isUser && message.confidence && !message.isError && (
        <div
          className={`mt-2 inline-flex items-center gap-2 rounded-full border px-2.5 py-1 text-xs font-semibold uppercase tracking-[0.1em] ${getConfidenceBadgeClass(
            message.confidence.level
          )}`}
        >
          {confidenceLabel} {message.confidence.level} ({message.confidence.score}%)
        </div>
      )}

      {!isUser && message.model && (
        <p className="mt-2 text-xs uppercase tracking-[0.14em] text-slate-500">{modelLabel}: {message.model}</p>
      )}

      {!isUser && message.retrievalDiagnostics && !message.isError && (
        <p className="mt-2 text-xs text-slate-600">
          {retrievalLabel}: {message.retrievalDiagnostics.rankedCount}/{message.retrievalDiagnostics.totalCandidates} ranked
          {' '}
          blocks
          {typeof message.retrievalDiagnostics.topScore === 'number'
            ? ` | ${topScoreLabel} ${message.retrievalDiagnostics.topScore.toFixed(2)}`
            : ''}
        </p>
      )}

      {!isUser && message.citations && message.citations.length > 0 && !message.isError && (
        <details className="mt-3 rounded-lg border border-slate-900/10 bg-slate-50 p-2">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.14em] text-slate-700">
            {topCitationsLabel}
          </summary>
          <div className="mt-2 space-y-2">
            {message.citations.map((citation) => (
              <div key={`${message.id}_${citation.rank}`} className="rounded-md border border-slate-200 bg-white p-2">
                <TranslatedText
                  text={`[${citation.rank}] ${citation.title}`}
                  sourceLanguageCode="en-IN"
                  targetLanguageCode={targetLanguageCode}
                  as="p"
                  className="text-xs font-semibold text-slate-800"
                />
                <p className="mt-1 text-xs text-slate-600">
                  kind={citation.kind} | score={citation.score.toFixed(2)}
                  {citation.path ? ` | ${citation.path}` : ''}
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
            {contextUsedLabel}
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto rounded bg-slate-950/90 p-3 text-xs text-slate-100">
            {message.graphContext}
          </pre>
        </details>
      )}
    </div>
  );
}
