'use client';

import { FormEvent, useState } from 'react';

type QueryInputProps = {
  repoName: string;
  onQuery: (question: string) => Promise<void>;
  loading: boolean;
  canRetry?: boolean;
  onRetry?: () => Promise<void> | void;
  onCancel?: () => void;
  labelPrefix: string;
  placeholder: string;
  askButtonText: string;
  loadingText: string;
  retryText: string;
  stopText: string;
};

export default function QueryInput({
  repoName,
  onQuery,
  loading,
  canRetry = false,
  onRetry,
  onCancel,
  labelPrefix,
  placeholder,
  askButtonText,
  loadingText,
  retryText,
  stopText
}: QueryInputProps) {
  const [question, setQuestion] = useState('');

  const canSubmit = question.trim().length > 0 && !loading;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    await onQuery(question.trim());
    setQuestion('');
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="repo-question" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-700">
          {labelPrefix} {repoName}
        </label>
        <textarea
          id="repo-question"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          disabled={loading}
          rows={4}
          placeholder={placeholder}
          className="w-full resize-none rounded-xl border border-slate-300/80 bg-white/80 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-amber-700 focus:ring-2 focus:ring-amber-200 disabled:cursor-not-allowed disabled:opacity-70"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!canSubmit}
          className="inline-flex flex-1 items-center justify-center rounded-xl bg-amber-600 px-4 py-3 text-sm font-semibold tracking-wide text-white transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          {loading ? loadingText : askButtonText}
        </button>

        <button
          type="button"
          onClick={() => onRetry?.()}
          disabled={!canRetry || loading}
          className="inline-flex items-center justify-center rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {retryText}
        </button>

        {loading && (
          <button
            type="button"
            onClick={() => onCancel?.()}
            className="inline-flex items-center justify-center rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-100"
          >
            {stopText}
          </button>
        )}
      </div>
    </form>
  );
}
