import React, { useMemo, useRef, useState } from 'react';
import {
  Download,
  Upload,
  FileJson,
  FileSpreadsheet,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import {
  buildJsonBackupPayload,
  buildFocusSessionsCsv,
  buildTasksCsv,
  parseAndValidateBackupJson,
  computeBackupMergePreview,
  mergeBackupIntoLocalStorage,
  triggerFileDownload,
  type BackupPayload,
  type BackupMergePreview,
} from '../utils/dataBackup';
import { storageService } from '../services/storageService';

export interface DataBackupPanelProps {
  user: {
    id?: string;
    email?: string;
    name?: string;
  };
  onRestoreComplete?: () => void;
}

function getDateStamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export const DataBackupPanel: React.FC<DataBackupPanelProps> = ({ user, onRestoreComplete }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [pendingRestore, setPendingRestore] = useState<{
    filename: string;
    payload: BackupPayload;
    preview: BackupMergePreview;
  } | null>(null);
  const [versionTick, setVersionTick] = useState(0);

  const summary = useMemo(() => {
    void versionTick;
    return buildJsonBackupPayload(user).counts;
  }, [user, versionTick]);

  const handleDownloadJson = () => {
    try {
      const payload = buildJsonBackupPayload(user);
      const stamp = getDateStamp();
      triggerFileDownload(
        JSON.stringify(payload, null, 2),
        `habit-tracker-backup-${stamp}.json`,
        'application/json;charset=utf-8'
      );
      setStatusMessage({ type: 'success', text: 'Full JSON backup downloaded safely.' });
    } catch {
      setStatusMessage({ type: 'error', text: 'Could not generate backup file. Please try again.' });
    }
  };

  const handleDownloadFocusCsv = () => {
    try {
      const csv = buildFocusSessionsCsv(storageService.getFocusSessions());
      triggerFileDownload(
        csv,
        `focus-sessions-${getDateStamp()}.csv`,
        'text/csv;charset=utf-8'
      );
      setStatusMessage({ type: 'success', text: 'Focus sessions CSV exported.' });
    } catch {
      setStatusMessage({ type: 'error', text: 'Could not export focus sessions CSV.' });
    }
  };

  const handleDownloadTasksCsv = () => {
    try {
      const csv = buildTasksCsv(storageService.getTasks());
      triggerFileDownload(
        csv,
        `tasks-${getDateStamp()}.csv`,
        'text/csv;charset=utf-8'
      );
      setStatusMessage({ type: 'success', text: 'Tasks CSV exported.' });
    } catch {
      setStatusMessage({ type: 'error', text: 'Could not export tasks CSV.' });
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setStatusMessage(null);
    if (file.size > 15 * 1024 * 1024) {
      setStatusMessage({ type: 'error', text: 'Backup file is too large (max 15 MB).' });
      return;
    }

    try {
      const text = await file.text();
      const result = parseAndValidateBackupJson(text);
      if (result.ok === false) {
        setPendingRestore(null);
        setStatusMessage({ type: 'error', text: result.error });
        return;
      }
      const preview = computeBackupMergePreview(result.payload, user.id);
      setPendingRestore({
        filename: file.name,
        payload: result.payload,
        preview,
      });
    } catch {
      setPendingRestore(null);
      setStatusMessage({ type: 'error', text: 'Could not read the selected file.' });
    }
  };

  const handleConfirmRestore = () => {
    if (!pendingRestore) return;
    try {
      const applied = mergeBackupIntoLocalStorage(pendingRestore.payload, user.id);
      setPendingRestore(null);
      setVersionTick((t) => t + 1);
      setStatusMessage({
        type: 'success',
        text:
          applied.totalAdded > 0
            ? `Merged ${applied.totalAdded} new ${applied.totalAdded === 1 ? 'record' : 'records'} (${applied.totalSkipped} existing records kept unchanged).`
            : `All ${applied.totalSkipped} records in this backup already exist. Nothing was overwritten.`,
      });
      onRestoreComplete?.();
    } catch {
      setStatusMessage({ type: 'error', text: 'Restore failed before completing. Existing data was preserved.' });
    }
  };

  const statItems = [
    { label: 'Tasks', value: summary.tasks },
    { label: 'Habits', value: summary.habits },
    { label: 'Focus logs', value: summary.focusSessions },
    { label: 'Note days', value: summary.dailyNotes },
    { label: 'Mock tests', value: summary.mockTests },
    { label: 'Revisions', value: summary.revisionSchedules },
  ];

  return (
    <div id="data-backup-panel" className="space-y-5">
      {/* Record Snapshot */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            Local Record Snapshot
          </h3>
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Safe Merge Enabled</span>
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {statItems.map((item) => (
            <div
              key={item.label}
              className="rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/80 dark:border-stone-800 px-3 py-2.5"
            >
              <div className="text-lg font-extrabold font-mono tabular-nums text-stone-900 dark:text-stone-100 leading-none">
                {item.value}
              </div>
              <div className="text-[11px] font-medium text-stone-500 dark:text-stone-400 mt-1">
                {item.label}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Export Controls */}
      <section className="space-y-2.5 pt-4 border-t border-stone-200/80 dark:border-stone-800">
        <div>
          <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            Export Your Data
          </h3>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
            Download a complete JSON backup for safe keeping or spreadsheets for review.
          </p>
        </div>

        <button
          id="backup-download-json-btn"
          type="button"
          onClick={handleDownloadJson}
          className="w-full min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-stone-900 hover:bg-stone-800 dark:bg-stone-100 dark:hover:bg-white text-white dark:text-stone-950 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <FileJson className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Download Full JSON Backup</span>
          <Download className="w-3.5 h-3.5 opacity-80 shrink-0" aria-hidden="true" />
        </button>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            id="backup-download-focus-csv-btn"
            type="button"
            onClick={handleDownloadFocusCsv}
            className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-white dark:bg-stone-800/80 hover:bg-stone-50 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            <span>Export Focus Logs (CSV)</span>
          </button>

          <button
            id="backup-download-tasks-csv-btn"
            type="button"
            onClick={handleDownloadTasksCsv}
            className="min-h-[44px] sm:min-h-[38px] px-3.5 rounded-xl bg-white dark:bg-stone-800/80 hover:bg-stone-50 dark:hover:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
            <span>Export Tasks (CSV)</span>
          </button>
        </div>
      </section>

      {/* Safe Merge Restore */}
      <section className="space-y-3 pt-4 border-t border-stone-200/80 dark:border-stone-800">
        <div>
          <h3 className="text-sm font-bold text-stone-900 dark:text-stone-100">
            Restore from Backup (Safe Merge)
          </h3>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5 leading-relaxed">
            Adds missing records from a JSON backup without deleting or overwriting anything you already have.
          </p>
        </div>

        <input
          ref={fileInputRef}
          id="backup-restore-file-input"
          type="file"
          accept=".json,application/json"
          onChange={handleFileChange}
          className="sr-only"
        />

        {!pendingRestore ? (
          <button
            id="backup-select-file-btn"
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full min-h-[44px] sm:min-h-[40px] px-4 rounded-xl bg-stone-50 dark:bg-stone-800/60 hover:bg-stone-100 dark:hover:bg-stone-800 border border-dashed border-stone-300 dark:border-stone-700 text-stone-700 dark:text-stone-200 text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4 text-stone-500 dark:text-stone-400 shrink-0" aria-hidden="true" />
            <span>Choose JSON Backup File to Preview</span>
          </button>
        ) : (
          <div
            id="backup-restore-preview-card"
            className="rounded-2xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 p-4 space-y-3"
          >
            <div className="min-w-0">
              <div className="text-xs font-bold text-stone-900 dark:text-stone-100 truncate">
                {pendingRestore.filename}
              </div>
              <div className="text-[11px] text-stone-500 dark:text-stone-400 tabular-nums mt-0.5">
                {pendingRestore.preview.totalAdded} new records to add · {pendingRestore.preview.totalSkipped} existing kept untouched
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[11px] tabular-nums">
              {[
                ['Tasks', pendingRestore.preview.added.tasks, pendingRestore.preview.skipped.tasks],
                ['Habits', pendingRestore.preview.added.habits, pendingRestore.preview.skipped.habits],
                ['Focus logs', pendingRestore.preview.added.focusSessions, pendingRestore.preview.skipped.focusSessions],
                ['Note days', pendingRestore.preview.added.dailyNotes, pendingRestore.preview.skipped.dailyNotes],
                ['Mock tests', pendingRestore.preview.added.mockTests, pendingRestore.preview.skipped.mockTests],
                ['Revisions', pendingRestore.preview.added.revisionSchedules, pendingRestore.preview.skipped.revisionSchedules],
              ].map(([label, added, skipped]) => (
                <div
                  key={label as string}
                  className="rounded-lg bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-700/80 px-2.5 py-1.5 flex items-center justify-between gap-1"
                >
                  <span className="text-stone-600 dark:text-stone-400 truncate">{label}</span>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    +{added}
                  </span>
                  <span className="sr-only"> ({skipped} skipped)</span>
                </div>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row gap-2 pt-1">
              <button
                id="backup-confirm-merge-btn"
                type="button"
                onClick={handleConfirmRestore}
                className="flex-1 min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
              >
                Confirm Merge Restore
              </button>
              <button
                type="button"
                onClick={() => setPendingRestore(null)}
                className="min-h-[44px] sm:min-h-[38px] px-4 rounded-xl bg-stone-200 hover:bg-stone-300 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-800 dark:text-stone-100 text-xs font-semibold transition-colors cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>

      {statusMessage && (
        <div
          role={statusMessage.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start gap-2 rounded-xl px-3.5 py-2.5 text-xs border ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-200'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          )}
          <span className="leading-relaxed">{statusMessage.text}</span>
        </div>
      )}
    </div>
  );
};
