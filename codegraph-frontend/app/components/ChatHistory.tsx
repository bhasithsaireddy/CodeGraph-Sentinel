'use client';

import TranslatedText from './TranslatedText';

type ChatThread = {
  id: string;
  repo: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messages: Array<{ id: string }>;
  languageCode?: string;
};

type ChatHistoryProps = {
  title: string;
  threads: ChatThread[];
  activeChatId: string | null;
  formatTime: (iso: string) => string;
  onOpen: (thread: any) => void;
  onRename?: (thread: any) => void;
  onDelete?: (thread: any) => void;
  emptyMessage: string;
  targetLanguageCode: string;
  renameLabel?: string;
  deleteLabel?: string;
  messagesLabel?: string;
};

export default function ChatHistory({
  title,
  threads,
  activeChatId,
  formatTime,
  onOpen,
  onRename,
  onDelete,
  emptyMessage,
  targetLanguageCode,
  renameLabel = 'Rename',
  deleteLabel = 'Delete',
  messagesLabel = 'messages'
}: ChatHistoryProps) {
  return (
    <div className="mt-4 rounded-xl border border-slate-900/10 bg-white/70 p-3">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-700">{title}</p>
      {threads.length > 0 ? (
        <div className="mt-3 space-y-2">
          {threads.map((thread) => {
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
                <button type="button" onClick={() => onOpen(thread)} className="w-full text-left">
                  <TranslatedText
                    text={thread.title}
                    sourceLanguageCode={thread.languageCode || 'en-IN'}
                    targetLanguageCode={targetLanguageCode}
                    as="p"
                    className="truncate text-sm font-semibold text-slate-900"
                  />
                  <p className="mt-1 truncate text-xs text-slate-600">{thread.repo}</p>
                  <p className="mt-1 text-xs text-slate-500">
                    {thread.messages.length} {messagesLabel} | {formatTime(thread.updatedAt)}
                  </p>
                </button>

                {(onRename || onDelete) && (
                  <div className="mt-2 flex gap-2">
                    {onRename && (
                      <button
                        type="button"
                        onClick={() => onRename(thread)}
                        className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        {renameLabel}
                      </button>
                    )}
                    {onDelete && (
                      <button
                        type="button"
                        onClick={() => onDelete(thread)}
                        className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700 transition hover:bg-red-100"
                      >
                        {deleteLabel}
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-2 text-sm text-slate-600">{emptyMessage}</p>
      )}
    </div>
  );
}
