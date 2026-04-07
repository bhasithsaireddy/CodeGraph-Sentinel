'use client';

import { FormEvent, useState } from 'react';

type RepoInputProps = {
  onSubmit: (owner: string, repo: string) => Promise<void>;
  loading: boolean;
  ownerLabel: string;
  repoLabel: string;
  ownerPlaceholder: string;
  repoPlaceholder: string;
  buttonText: string;
  loadingText: string;
};

export default function RepoInput({
  onSubmit,
  loading,
  ownerLabel,
  repoLabel,
  ownerPlaceholder,
  repoPlaceholder,
  buttonText,
  loadingText
}: RepoInputProps) {
  const [owner, setOwner] = useState('facebook');
  const [repo, setRepo] = useState('react');

  const canSubmit = owner.trim().length > 0 && repo.trim().length > 0 && !loading;

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canSubmit) {
      return;
    }

    await onSubmit(owner.trim(), repo.trim());
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <label htmlFor="repo-owner" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-700">
          {ownerLabel}
        </label>
        <input
          id="repo-owner"
          type="text"
          value={owner}
          onChange={(event) => setOwner(event.target.value)}
          disabled={loading}
          placeholder={ownerPlaceholder}
          className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-cyan-700 focus:ring-2 focus:ring-cyan-200 disabled:cursor-not-allowed disabled:opacity-70"
        />
      </div>

      <div className="space-y-2">
        <label htmlFor="repo-name" className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-700">
          {repoLabel}
        </label>
        <input
          id="repo-name"
          type="text"
          value={repo}
          onChange={(event) => setRepo(event.target.value)}
          disabled={loading}
          placeholder={repoPlaceholder}
          className="w-full rounded-xl border border-slate-300/80 bg-white/80 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-cyan-700 focus:ring-2 focus:ring-cyan-200 disabled:cursor-not-allowed disabled:opacity-70"
        />
      </div>

      <button
        type="submit"
        disabled={!canSubmit}
        className="inline-flex w-full items-center justify-center rounded-xl bg-cyan-800 px-4 py-3 text-sm font-semibold tracking-wide text-white transition hover:bg-cyan-700 disabled:cursor-not-allowed disabled:bg-slate-400"
      >
        {loading ? loadingText : buttonText}
      </button>
    </form>
  );
}
