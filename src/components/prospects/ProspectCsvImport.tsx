'use client';

import { useRef, useState } from 'react';
import { AlertTriangle, Download, FileUp, X } from 'lucide-react';
import {
  downloadExampleJacResearchCsv,
  previewJacResearchCsv,
  selectImportableProspects,
  type CsvPreview,
  type PreviewRow,
} from '@/lib/prospects/csvImport';
import { localIsoDate } from '@/lib/prospects/manualProspectForm';
import type { AnyProspect } from '@/lib/prospects/types';

interface ProspectCsvImportProps {
  existing: AnyProspect[];
  disabled?: boolean;
  onImport: (
    prospects: ReturnType<typeof selectImportableProspects>
  ) => { ok: true; imported: number } | { ok: false; error: string };
  onClose: () => void;
}

type Phase = 'pick' | 'preview' | 'done';

const STATUS_PILL: Record<PreviewRow['status'], string> = {
  accepted: 'bg-emerald-700 text-white',
  rejected: 'bg-red-700 text-white',
  duplicate: 'bg-amber-600 text-white',
};

export default function ProspectCsvImport({ existing, disabled, onImport, onClose }: ProspectCsvImportProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>('pick');
  const [fileError, setFileError] = useState<string | null>(null);
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [includeDuplicates, setIncludeDuplicates] = useState<Set<number>>(new Set());
  const [importError, setImportError] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<{ imported: number; skippedDuplicates: number; rejected: number } | null>(
    null
  );

  const resetToPick = () => {
    setPhase('pick');
    setFileError(null);
    setPreview(null);
    setIncludeDuplicates(new Set());
    setImportError(null);
    setResultSummary(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  const readFile = async (file: File) => {
    setFileError(null);
    setImportError(null);
    setResultSummary(null);
    if (!file.name.toLowerCase().endsWith('.csv') && file.type && !file.type.includes('csv') && file.type !== 'text/plain') {
      setFileError('Choose a .csv file.');
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      setFileError('The file could not be read.');
      return;
    }
    const result = previewJacResearchCsv(text, existing, localIsoDate());
    if (!result.ok) {
      setFileError(result.error);
      setPreview(null);
      setPhase('pick');
      return;
    }
    setPreview(result);
    setIncludeDuplicates(new Set());
    setPhase('preview');
  };

  const toggleDuplicate = (rowNumber: number) => {
    setIncludeDuplicates((prev) => {
      const next = new Set(prev);
      if (next.has(rowNumber)) next.delete(rowNumber);
      else next.add(rowNumber);
      return next;
    });
  };

  const confirmImport = () => {
    if (!preview) return;
    setImportError(null);
    const prospects = selectImportableProspects(preview, {
      includeDuplicateRowNumbers: Array.from(includeDuplicates),
    });
    if (prospects.length === 0) {
      setImportError('Nothing to import. Accept at least one row, or include a flagged duplicate.');
      return;
    }
    const result = onImport(prospects);
    if (!result.ok) {
      setImportError(result.error);
      return;
    }
    setResultSummary({
      imported: result.imported,
      skippedDuplicates: preview.summary.duplicates - includeDuplicates.size,
      rejected: preview.summary.rejected,
    });
    setPhase('done');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="csv-import-title"
      data-testid="prospect-csv-import"
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-xl dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-700">
          <div>
            <h2 id="csv-import-title" className="text-lg font-semibold text-slate-900 dark:text-white">
              Import JAC Research CSV V1
            </h2>
            <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-300">
              Preview first. Existing prospects are never overwritten. No pricing or cleaning type is inferred.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Close import"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="overflow-y-auto px-4 py-4">
          {phase === 'pick' && (
            <div className="space-y-4">
              <p className="text-sm text-slate-700 dark:text-slate-200">
                Required columns: <code className="text-xs">name</code>, <code className="text-xs">address</code>. Optional:{' '}
                <code className="text-xs">record_id</code>, <code className="text-xs">property_id</code>, coordinates,{' '}
                <code className="text-xs">property_type</code> (blank → unclassified; never auto-commercial),{' '}
                <code className="text-xs">project_type</code>, source fields, status, notes. UTF-8 CSV with quoted commas and
                newlines.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  disabled={disabled}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                  data-testid="csv-choose-file"
                >
                  <FileUp className="h-4 w-4" aria-hidden="true" />
                  Choose CSV file
                </button>
                <button
                  type="button"
                  onClick={downloadExampleJacResearchCsv}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
                  data-testid="csv-download-template"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download example template
                </button>
              </div>
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv,text/plain"
                className="sr-only"
                data-testid="csv-file-input"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void readFile(file);
                }}
              />
              {fileError && (
                <p role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {fileError}
                </p>
              )}
            </div>
          )}

          {phase === 'preview' && preview && (
            <div className="space-y-4">
              <div
                className="flex flex-wrap gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                data-testid="csv-preview-summary"
              >
                <span>
                  Accepted: <strong>{preview.summary.accepted}</strong>
                </span>
                <span>
                  Rejected: <strong>{preview.summary.rejected}</strong>
                </span>
                <span>
                  Duplicates flagged: <strong>{preview.summary.duplicates}</strong>
                </span>
                <span>
                  Total rows: <strong>{preview.summary.total}</strong>
                </span>
              </div>
              {preview.unknownHeaders.length > 0 && (
                <p className="text-sm text-amber-800 dark:text-amber-200" data-testid="csv-unknown-headers">
                  Unknown columns preserved on imported rows when non-empty:{' '}
                  {preview.unknownHeaders.join(', ')}.
                </p>
              )}
              <ul className="space-y-2" data-testid="csv-preview-rows">
                {preview.rows.map((row) => (
                  <li
                    key={row.rowNumber}
                    className="rounded-xl border border-slate-200 p-3 text-sm dark:border-slate-700"
                    data-testid={`csv-row-${row.rowNumber}`}
                    data-status={row.status}
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_PILL[row.status]}`}>
                        {row.status}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-white">Row {row.rowNumber}</span>
                      <span className="text-slate-600 dark:text-slate-300">
                        {row.raw.name || '(no name)'} · {row.raw.address || '(no address)'}
                      </span>
                    </div>
                    {row.errors.length > 0 && (
                      <ul className="mt-2 list-disc pl-5 text-red-700 dark:text-red-300">
                        {row.errors.map((e) => (
                          <li key={e}>{e}</li>
                        ))}
                      </ul>
                    )}
                    {row.warnings.length > 0 && (
                      <ul className="mt-2 list-disc pl-5 text-amber-800 dark:text-amber-200">
                        {row.warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    )}
                    {row.duplicates.length > 0 && (
                      <ul className="mt-2 list-disc pl-5 text-amber-900 dark:text-amber-100">
                        {row.duplicates.map((d) => (
                          <li key={`${d.againstId}-${d.label}`}>{d.label}</li>
                        ))}
                      </ul>
                    )}
                    {row.status === 'duplicate' && (
                      <label className="mt-2 flex items-center gap-2 text-slate-800 dark:text-slate-100">
                        <input
                          type="checkbox"
                          checked={includeDuplicates.has(row.rowNumber)}
                          onChange={() => toggleDuplicate(row.rowNumber)}
                          data-testid={`csv-include-dup-${row.rowNumber}`}
                        />
                        Import anyway as a new prospect (does not overwrite)
                      </label>
                    )}
                  </li>
                ))}
              </ul>
              {importError && (
                <p role="alert" className="flex gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  {importError}
                </p>
              )}
            </div>
          )}

          {phase === 'done' && resultSummary && (
            <div className="space-y-3" data-testid="csv-import-done">
              <p className="text-sm text-slate-800 dark:text-slate-100">
                Imported <strong>{resultSummary.imported}</strong> prospect
                {resultSummary.imported === 1 ? '' : 's'}. Rejected rows left out:{' '}
                <strong>{resultSummary.rejected}</strong>. Duplicate rows skipped:{' '}
                <strong>{resultSummary.skippedDuplicates}</strong>.
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Imported records are marked as import provenance. Quote handoff and pricing are unchanged.
              </p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-4 py-3 dark:border-slate-700">
          {phase === 'pick' && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              Cancel
            </button>
          )}
          {phase === 'preview' && (
            <>
              <button
                type="button"
                onClick={resetToPick}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-800"
                data-testid="csv-cancel-preview"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmImport}
                disabled={disabled || (preview?.summary.accepted === 0 && includeDuplicates.size === 0)}
                className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-50"
                data-testid="csv-confirm-import"
              >
                Confirm import
              </button>
            </>
          )}
          {phase === 'done' && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
              data-testid="csv-close-done"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
