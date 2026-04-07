'use client';

import TranslatedText from './TranslatedText';

type EvaluationCase = {
  id: string;
};

type EvaluationResult = {
  caseId: string;
  name: string;
  passed: boolean;
  keywordHitRate: number | null;
  confidenceScore: number;
  citationCount: number;
  error?: string;
};

type EvaluationRun = {
  id: string;
  repo: string;
  createdAt: string;
  summary: {
    passRate: number;
    avgConfidence: number;
    avgLatencyMs: number;
  };
  results: EvaluationResult[];
};

type EvalDashboardProps = {
  canRunEvaluation: boolean;
  selectedRepo: string;
  isEvalLoading: boolean;
  isEvalRunning: boolean;
  evalCases: EvaluationCase[];
  evalRuns: EvaluationRun[];
  evalError: string | null;
  formatTime: (iso: string) => string;
  onAddCase: () => void;
  onRunSuite: () => void;
  targetLanguageCode: string;
  titleLabel: string;
  addCaseLabel: string;
  runSuiteLabel: string;
  runningLabel: string;
  descriptionLabel: string;
  loadingLabel: string;
  casesLabel: string;
  runsLabel: string;
  latestRunLabel: string;
  repoLabel: string;
  passRateLabel: string;
  avgConfidenceLabel: string;
  avgLatencyLabel: string;
  confidenceLabel: string;
  passedLabel: string;
  yesLabel: string;
  noLabel: string;
  citationsLabel: string;
  keywordHitLabel: string;
};

export default function EvalDashboard({
  canRunEvaluation,
  selectedRepo,
  isEvalLoading,
  isEvalRunning,
  evalCases,
  evalRuns,
  evalError,
  formatTime,
  onAddCase,
  onRunSuite,
  targetLanguageCode,
  titleLabel,
  addCaseLabel,
  runSuiteLabel,
  runningLabel,
  descriptionLabel,
  loadingLabel,
  casesLabel,
  runsLabel,
  latestRunLabel,
  repoLabel,
  passRateLabel,
  avgConfidenceLabel,
  avgLatencyLabel,
  confidenceLabel,
  passedLabel,
  yesLabel,
  noLabel,
  citationsLabel,
  keywordHitLabel
}: EvalDashboardProps) {
  const latestRun = evalRuns[0];

  return (
    <article className="surface-card animate-rise" style={{ animationDelay: '240ms' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-lg font-semibold text-slate-900">{titleLabel}</h3>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onAddCase}
            disabled={!canRunEvaluation}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold tracking-wide text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {addCaseLabel}
          </button>
          <button
            type="button"
            onClick={onRunSuite}
            disabled={!selectedRepo || isEvalRunning || !canRunEvaluation}
            className="rounded-lg bg-cyan-700 px-3 py-1.5 text-xs font-semibold tracking-wide text-white transition hover:bg-cyan-600 disabled:cursor-not-allowed disabled:bg-slate-400"
          >
            {isEvalRunning ? runningLabel : runSuiteLabel}
          </button>
        </div>
      </div>

      <p className="mt-2 text-sm text-slate-700">{descriptionLabel}</p>

      {isEvalLoading && <p className="mt-3 text-sm text-cyan-800">{loadingLabel}</p>}

      {evalError && (
        <TranslatedText
          text={evalError}
          sourceLanguageCode="en-IN"
          targetLanguageCode={targetLanguageCode}
          as="p"
          className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700"
        />
      )}

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="stat-chip">
          <span>{casesLabel}</span>
          <strong>{evalCases.length}</strong>
        </div>
        <div className="stat-chip">
          <span>{runsLabel}</span>
          <strong>{evalRuns.length}</strong>
        </div>
      </div>

      {latestRun && (
        <div className="mt-4 rounded-xl border border-slate-900/10 bg-white/70 p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-700">{latestRunLabel}</p>
          <p className="mt-2 text-sm text-slate-800">
            {repoLabel} <span className="font-semibold">{latestRun.repo}</span> | {formatTime(latestRun.createdAt)}
          </p>

          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              {passRateLabel}: <span className="font-semibold">{Math.round(latestRun.summary.passRate * 100)}%</span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              {avgConfidenceLabel}: <span className="font-semibold">{latestRun.summary.avgConfidence}%</span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
              {avgLatencyLabel}: <span className="font-semibold">{latestRun.summary.avgLatencyMs}ms</span>
            </div>
          </div>

          <div className="mt-3 space-y-2">
            {latestRun.results.slice(0, 6).map((result) => (
              <div
                key={`${latestRun.id}_${result.caseId}`}
                className={`rounded-lg border px-3 py-2 ${
                  result.passed ? 'border-emerald-300 bg-emerald-50' : 'border-red-300 bg-red-50'
                }`}
              >
                <TranslatedText
                  text={result.name}
                  sourceLanguageCode="en-IN"
                  targetLanguageCode={targetLanguageCode}
                  as="p"
                  className="text-sm font-semibold text-slate-900"
                />
                <p className="mt-1 text-xs text-slate-700">
                  {passedLabel}={result.passed ? yesLabel : noLabel} | {confidenceLabel}={result.confidenceScore}% | {citationsLabel}={result.citationCount}
                  {typeof result.keywordHitRate === 'number' ? ` | ${keywordHitLabel}=${Math.round(result.keywordHitRate * 100)}%` : ''}
                </p>
                {result.error && (
                  <TranslatedText
                    text={result.error}
                    sourceLanguageCode="en-IN"
                    targetLanguageCode={targetLanguageCode}
                    as="p"
                    className="mt-1 text-xs text-red-700"
                  />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}
