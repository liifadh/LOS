// src/components/audit/EntityAuditTimeline.tsx
import React from 'react';
import { EntityAuditEvent } from '../../types.ts';
import { formatAuditAction, extractAuditDiffs } from '../../lib/labels.ts';
import { History, ArrowRight } from 'lucide-react';

interface EntityAuditTimelineProps {
  events?: EntityAuditEvent[];
  userNamesMap?: Record<string, string>;
  title?: string;
  emptyText?: string;
}

export const EntityAuditTimeline: React.FC<EntityAuditTimelineProps> = ({
  events = [],
  userNamesMap,
  title = 'Riwayat Perubahan Data',
  emptyText = 'Belum ada catatan perubahan data pada rekaman ini.',
}) => {
  const formatDateTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString('id-ID', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="p-4 sm:p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-3.5">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300">
          <History className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
          <span>{title} ({events.length})</span>
        </div>
      </div>

      {events.length === 0 ? (
        <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800/80 text-center text-[11px] text-slate-500 dark:text-slate-400">
          {emptyText}
        </div>
      ) : (
        <div className="space-y-2.5">
          {events.map((ev) => {
            const diffs = extractAuditDiffs(ev.oldValue, ev.newValue, userNamesMap);
            return (
              <div
                key={ev.id}
                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    <span className="font-semibold text-slate-900 dark:text-white break-words">
                      {formatAuditAction(ev.action)}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      oleh <strong className="text-slate-700 dark:text-slate-300">{ev.userName || 'Sistem'}</strong>
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                    {formatDateTime(ev.createdAt)}
                  </span>
                </div>

                {diffs.length > 0 && (
                  <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5 text-[11px]">
                    {diffs.map((d) => (
                      <div key={d.key} className="flex flex-wrap items-center gap-1.5 text-slate-600 dark:text-slate-300">
                        <span className="text-slate-500 dark:text-slate-400 font-medium">{d.label}:</span>
                        {d.oldText !== undefined && d.newText !== undefined ? (
                          <>
                            <span className="px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 line-through decoration-rose-400/60 break-words max-w-full">
                              {d.oldText}
                            </span>
                            <ArrowRight className="w-3 h-3 text-slate-400 shrink-0" />
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 font-semibold break-words max-w-full">
                              {d.newText}
                            </span>
                          </>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-medium break-words max-w-full">
                            {d.newText ?? d.oldText ?? '-'}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
