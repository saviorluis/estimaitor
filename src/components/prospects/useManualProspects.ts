'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_PROSPECT_SETTINGS,
  createManualProspectId,
  readManualProspects,
  readProspectSettings,
  writeManualProspects,
  writeProspectSettings,
  type ProspectSettings,
  type WriteResult,
} from '@/lib/prospects/manualStore';
import { withPrimaryCleaningOpportunityIfEmpty } from '@/lib/prospects/estimateHandoff';
import { buildManualProspect, type ManualProspectFields } from '@/lib/prospects/manualProspectForm';
import { applyStatusChange, mergeEdit, undoStatusChange, type StatusChange } from '@/lib/prospects/manualUpdates';
import type { CleaningOpportunityKind, ManualProspect, ProspectStatus } from '@/lib/prospects/types';

export type ManualStatus = 'loading' | 'ready' | 'unreadable';
export type SaveResult = { ok: true; prospect: ManualProspect } | { ok: false; error: string };
export type StatusChangeResult = { ok: true; change: StatusChange } | { ok: false; error: string };

export function useManualProspects() {
  const [status, setStatus] = useState<ManualStatus>('loading');
  const [prospects, setProspects] = useState<ManualProspect[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<ProspectSettings>(DEFAULT_PROSPECT_SETTINGS);

  useEffect(() => {
    const result = readManualProspects(window.localStorage);
    if (result.ok) {
      setProspects(result.prospects);
      setStatus('ready');
    } else {
      setError(result.error);
      setStatus('unreadable');
    }
    setSettings(readProspectSettings(window.localStorage));
  }, []);

  // Always re-read before writing, so a change made in another tab is not overwritten.
  const commit = useCallback(
    (change: (current: ManualProspect[]) => ManualProspect[]): WriteResult => {
      if (status !== 'ready') return { ok: false, error: 'Saved prospects cannot be changed right now.' };
      const latest = readManualProspects(window.localStorage);
      if (!latest.ok) return latest;
      const next = change(latest.prospects);
      if (next === latest.prospects) {
        setProspects(next);
        return { ok: true };
      }
      const result = writeManualProspects(window.localStorage, next);
      if (result.ok) setProspects(next);
      return result;
    },
    [status]
  );

  const create = useCallback(
    (fields: ManualProspectFields): SaveResult => {
      const now = new Date();
      const at = now.toISOString();
      const prospect = buildManualProspect(fields, { id: createManualProspectId(now), createdAt: at, updatedAt: at });
      const result = commit((current) => [prospect, ...current]);
      return result.ok ? { ok: true, prospect } : result;
    },
    [commit]
  );

  const update = useCallback(
    (id: string, fields: ManualProspectFields): SaveResult => {
      const box: { saved?: ManualProspect } = {};
      const result = commit((current) =>
        current.map((p) => {
          if (p.id !== id) return p;
          box.saved = mergeEdit(p, buildManualProspect(fields, { id, createdAt: p.createdAt, updatedAt: new Date().toISOString() }));
          return box.saved;
        })
      );
      if (!result.ok) return result;
      return box.saved ? { ok: true, prospect: box.saved } : { ok: false, error: 'This prospect no longer exists.' };
    },
    [commit]
  );

  const updateStatus = useCallback(
    (id: string, next: ProspectStatus): StatusChangeResult => {
      const box: { change?: StatusChange | null } = {};
      const result = commit((current) => {
        const applied = applyStatusChange(current, id, next);
        box.change = applied.change;
        return applied.change ? applied.prospects : current;
      });
      if (!result.ok) return result;
      return box.change ? { ok: true, change: box.change } : { ok: false, error: 'The status was not changed.' };
    },
    [commit]
  );

  const undoStatus = useCallback(
    (change: StatusChange): WriteResult => {
      let restored = false;
      const result = commit((current) => {
        const undone = undoStatusChange(current, change);
        restored = undone.restored;
        return undone.restored ? undone.prospects : current;
      });
      if (!result.ok) return result;
      return restored ? { ok: true } : { ok: false, error: 'Not undone: this prospect was changed after that update.' };
    },
    [commit]
  );

  const remove = useCallback((id: string) => commit((current) => current.filter((p) => p.id !== id)), [commit]);

  /**
   * Saves Cleaning Opportunity as primary only when the prospect has none.
   * Never overwrites an existing primary from Make Quote.
   */
  const setPrimaryCleaningOpportunityIfEmpty = useCallback(
    (id: string, kind: CleaningOpportunityKind): SaveResult => {
      const box: { saved?: ManualProspect; skipped?: ManualProspect } = {};
      const result = commit((current) =>
        current.map((p) => {
          if (p.id !== id) return p;
          const next = withPrimaryCleaningOpportunityIfEmpty(p, kind);
          if (!next.saved) {
            box.skipped = p;
            return p;
          }
          box.saved = next.prospect;
          return next.prospect;
        })
      );
      if (!result.ok) return result;
      if (box.saved) return { ok: true, prospect: box.saved };
      if (box.skipped) return { ok: true, prospect: box.skipped };
      return { ok: false, error: 'This prospect no longer exists.' };
    },
    [commit]
  );

  /** Appends imported prospects. Never overwrites an existing id. */
  const importMany = useCallback(
    (incoming: ManualProspect[]): { ok: true; imported: number } | { ok: false; error: string } => {
      if (incoming.length === 0) return { ok: true, imported: 0 };
      let imported = 0;
      const result = commit((current) => {
        const ids = new Set(current.map((p) => p.id));
        const additions = incoming.filter((p) => !ids.has(p.id));
        imported = additions.length;
        return additions.length === 0 ? current : [...additions, ...current];
      });
      return result.ok ? { ok: true, imported } : result;
    },
    [commit]
  );

  const setShowSampleData = useCallback((showSampleData: boolean) => {
    const next = { showSampleData };
    setSettings(next);
    writeProspectSettings(window.localStorage, next);
  }, []);

  return {
    status,
    error,
    prospects,
    create,
    update,
    updateStatus,
    undoStatus,
    remove,
    setPrimaryCleaningOpportunityIfEmpty,
    importMany,
    editable: status === 'ready',
    showSampleData: settings.showSampleData,
    setShowSampleData,
  };
}

export type ManualProspectsApi = ReturnType<typeof useManualProspects>;
