'use client';

import { useState } from 'react';
import { getProjectTypeDisplay } from '@/lib/utils';
import type { ProjectType } from '@/lib/types';
import {
  enterPreliminary,
  isEstimatorProjectType,
  isOfficeDistanceInRange,
  isSquareFootageInRange,
  markVerified,
  replaceVerified,
  returnVerifiedToUnverified,
} from '@/lib/prospects/measurements';
import { localIsoDate, type DraftErrors, type ProspectDraft } from '@/lib/prospects/manualProspectForm';
import {
  ESTIMATOR_PROJECT_TYPES,
  MEASUREMENT_CONFIDENCES,
  MEASUREMENT_SOURCE_KINDS,
  MEASUREMENT_SOURCE_LABELS,
  type DualMeasurement,
  type MeasurementConfidence,
  type MeasurementSourceKind,
  type PricingMeasurement,
  type VerifiedHistoryEntry,
  type VerifiedMeasurement,
} from '@/lib/prospects/types';

const INPUT =
  'w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-transparent focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)] dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-400';
const INPUT_OK = 'border-slate-300 dark:border-slate-600';
const INPUT_ERROR = 'border-red-600 dark:border-red-400';
const LABEL = 'block text-sm font-medium text-slate-800 dark:text-slate-100';
const HINT = 'mt-1 text-xs text-slate-600 dark:text-slate-300';
const ERROR_TEXT = 'mt-1 text-sm text-red-700 dark:text-red-300';
const BUTTON =
  'rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-100 dark:hover:bg-slate-700';

type Kind = 'squareFootage' | 'estimatorProjectType' | 'officeDistance';

interface MeasurementFieldsProps {
  draft: ProspectDraft;
  errors: DraftErrors;
  onChange: (patch: Partial<ProspectDraft>) => void;
}

export function MeasurementFields({ draft, errors, onChange }: MeasurementFieldsProps) {
  return (
    <section className="space-y-4" aria-label="Pricing measurements">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">Pricing measurements</h3>
      <p className={HINT}>
        Saving stores a preliminary value only. Use Mark verified to confirm a measurement. Source or confidence never verifies it.
      </p>
      <NumberMeasureBlock
        kind="squareFootage"
        legend="Square feet"
        hint="Optional. Pricing uses a whole number from 100 to 1,000,000. A stored value outside that range can be left unchanged. Changing it requires a value in range. Blank means missing."
        draft={draft}
        errors={errors}
        onChange={onChange}
        value={draft.squareFootage}
        source={draft.squareFootageSource}
        confidence={draft.squareFootageConfidence}
        note={draft.squareFootageNote}
        verified={draft.squareFootageVerified}
        history={draft.squareFootageHistory}
        parse={(raw) => {
          const n = Number(raw.replace(/[,$\s]/g, ''));
          return isSquareFootageInRange(n) ? n : null;
        }}
        format={(n) => String(n)}
        applySlots={(measure) => ({
          squareFootage: measure?.preliminary ? String(measure.preliminary.value) : '',
          squareFootageSource: measure?.preliminary?.source || '',
          squareFootageConfidence: measure?.preliminary?.confidence || '',
          squareFootageNote: measure?.preliminary?.note || '',
          squareFootageVerified: measure?.verified,
          squareFootageHistory: measure?.verifiedHistory,
        })}
        currentMeasure={{
          preliminary: numberPreliminary(draft.squareFootage, draft.squareFootageSource, draft.squareFootageConfidence, draft.squareFootageNote, isSquareFootageInRange),
          verified: draft.squareFootageVerified,
          verifiedHistory: draft.squareFootageHistory,
        }}
      />
      <ProjectTypeMeasureBlock draft={draft} errors={errors} onChange={onChange} />
      <NumberMeasureBlock
        kind="officeDistance"
        legend="Distance from office (miles)"
        hint="Optional. One-way miles from 0 to 500. Blank means missing. No lookup is performed."
        draft={draft}
        errors={errors}
        onChange={onChange}
        value={draft.distanceFromOffice}
        source={draft.officeDistanceSource}
        confidence={draft.officeDistanceConfidence}
        note={draft.officeDistanceNote}
        verified={draft.officeDistanceVerified}
        history={draft.officeDistanceHistory}
        parse={(raw) => {
          const n = Number(raw.replace(/[,$\s]/g, ''));
          return isOfficeDistanceInRange(n) ? n : null;
        }}
        format={(n) => String(n)}
        applySlots={(measure) => ({
          distanceFromOffice: measure?.preliminary ? String(measure.preliminary.value) : '',
          officeDistanceSource: measure?.preliminary?.source || '',
          officeDistanceConfidence: measure?.preliminary?.confidence || '',
          officeDistanceNote: measure?.preliminary?.note || '',
          officeDistanceVerified: measure?.verified,
          officeDistanceHistory: measure?.verifiedHistory,
        })}
        currentMeasure={{
          preliminary: numberPreliminary(draft.distanceFromOffice, draft.officeDistanceSource, draft.officeDistanceConfidence, draft.officeDistanceNote, isOfficeDistanceInRange),
          verified: draft.officeDistanceVerified,
          verifiedHistory: draft.officeDistanceHistory,
        }}
      />
    </section>
  );
}

function numberPreliminary(
  raw: string,
  source: MeasurementSourceKind | '',
  confidence: MeasurementConfidence | '',
  note: string,
  inRange: (value: unknown) => value is number
): PricingMeasurement<number> | undefined {
  const n = Number(raw.replace(/[,$\s]/g, ''));
  if (!raw.trim() || !inRange(n)) return undefined;
  const measurement: PricingMeasurement<number> = { value: n, source: source || 'contractor_entered' };
  if (confidence) measurement.confidence = confidence;
  if (note.trim()) measurement.note = note.trim();
  return measurement;
}

function NumberMeasureBlock<T extends number>({
  kind,
  legend,
  hint,
  errors,
  onChange,
  value,
  source,
  confidence,
  note,
  verified,
  history,
  parse,
  format,
  applySlots,
  currentMeasure,
}: {
  kind: Kind;
  legend: string;
  hint: string;
  draft: ProspectDraft;
  errors: DraftErrors;
  onChange: (patch: Partial<ProspectDraft>) => void;
  value: string;
  source: MeasurementSourceKind | '';
  confidence: MeasurementConfidence | '';
  note: string;
  verified?: VerifiedMeasurement<T>;
  history?: VerifiedHistoryEntry<T>[];
  parse: (raw: string) => T | null;
  format: (value: T) => string;
  applySlots: (measure: DualMeasurement<T> | undefined) => Partial<ProspectDraft>;
  currentMeasure: DualMeasurement<T>;
}) {
  const valueField = kind === 'squareFootage' ? 'squareFootage' : 'distanceFromOffice';
  const sourceField = kind === 'squareFootage' ? 'squareFootageSource' : 'officeDistanceSource';
  const confidenceField = kind === 'squareFootage' ? 'squareFootageConfidence' : 'officeDistanceConfidence';
  const noteField = kind === 'squareFootage' ? 'squareFootageNote' : 'officeDistanceNote';
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceValue, setReplaceValue] = useState('');
  const [replaceSource, setReplaceSource] = useState<MeasurementSourceKind | ''>('contractor_entered');
  const [replaceNote, setReplaceNote] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const today = localIsoDate();

  const mark = () => {
    const parsed = parse(value);
    if (parsed === null) {
      setActionError('Enter an in-range preliminary value before marking it verified.');
      return;
    }
    const preliminary: PricingMeasurement<T> = {
      value: parsed,
      source: source || 'contractor_entered',
    };
    if (confidence) preliminary.confidence = confidence;
    if (note.trim()) preliminary.note = note.trim();
    const next = markVerified(enterPreliminary(currentMeasure, preliminary), today, preliminary);
    onChange(applySlots(next));
    setActionError(null);
  };

  const confirmReplace = () => {
    const parsed = parse(replaceValue);
    if (parsed === null) {
      setActionError('Enter an in-range replacement value.');
      return;
    }
    const measurement: PricingMeasurement<T> = { value: parsed, source: replaceSource || 'contractor_entered' };
    if (replaceNote.trim()) measurement.note = replaceNote.trim();
    onChange(applySlots(replaceVerified(currentMeasure, measurement, today)));
    setReplaceOpen(false);
    setReplaceValue('');
    setReplaceNote('');
    setActionError(null);
  };

  const unverify = () => {
    onChange(applySlots(returnVerifiedToUnverified(currentMeasure, today)));
    setReplaceOpen(false);
    setActionError(null);
  };

  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700" data-testid={`measure-${kind}`}>
      <legend className={LABEL}>{legend}</legend>
      <p className={HINT}>{hint}</p>
      <p className="text-xs font-medium text-slate-700 dark:text-slate-200" data-testid={`measure-${kind}-status`}>
        {verified ? 'Verified' : value.trim() ? 'Preliminary' : 'Missing'}
        {verified && value.trim() ? ' · preliminary also stored' : ''}
      </p>
      <label className={LABEL} htmlFor={`pf-${valueField}`}>
        Preliminary {legend.toLowerCase()}
      </label>
      <input
        id={`pf-${valueField}`}
        name={valueField}
        value={value}
        onChange={(e) => onChange({ [valueField]: e.target.value } as Partial<ProspectDraft>)}
        inputMode={kind === 'officeDistance' ? 'decimal' : 'numeric'}
        autoComplete="off"
        aria-invalid={errors[valueField] ? true : undefined}
        className={`${INPUT} ${errors[valueField] ? INPUT_ERROR : INPUT_OK}`}
      />
      {errors[valueField] && <p className={ERROR_TEXT}>{errors[valueField]}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <SourceSelect id={`pf-${sourceField}`} value={source} onChange={(next) => onChange({ [sourceField]: next } as Partial<ProspectDraft>)} />
        <ConfidenceSelect
          id={`pf-${confidenceField}`}
          value={confidence}
          onChange={(next) => onChange({ [confidenceField]: next } as Partial<ProspectDraft>)}
        />
      </div>
      <label className={LABEL} htmlFor={`pf-${noteField}`}>
        Measurement note
      </label>
      <input
        id={`pf-${noteField}`}
        name={noteField}
        value={note}
        onChange={(e) => onChange({ [noteField]: e.target.value } as Partial<ProspectDraft>)}
        className={`${INPUT} ${INPUT_OK}`}
        autoComplete="off"
      />
      {verified && (
        <p className="text-sm text-slate-800 dark:text-slate-100" data-testid={`measure-${kind}-verified`}>
          Verified {format(verified.value)} · {MEASUREMENT_SOURCE_LABELS[verified.source]} · {verified.verifiedAt}
          {verified.note ? ` · ${verified.note}` : ''}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!verified && (
          <button type="button" className={BUTTON} data-testid={`mark-verified-${kind}`} onClick={mark}>
            Mark verified
          </button>
        )}
        {verified && (
          <>
            <button type="button" className={BUTTON} data-testid={`replace-verified-${kind}`} onClick={() => setReplaceOpen(true)}>
              Replace verified
            </button>
            <button type="button" className={BUTTON} data-testid={`unverify-${kind}`} onClick={unverify}>
              Return to unverified
            </button>
          </>
        )}
      </div>
      {replaceOpen && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-900" data-testid={`replace-panel-${kind}`}>
          <label className={LABEL} htmlFor={`pf-${kind}-replace-value`}>
            Replacement verified value
          </label>
          <input
            id={`pf-${kind}-replace-value`}
            value={replaceValue}
            onChange={(e) => setReplaceValue(e.target.value)}
            className={`${INPUT} ${INPUT_OK}`}
            inputMode={kind === 'officeDistance' ? 'decimal' : 'numeric'}
          />
          <SourceSelect id={`pf-${kind}-replace-source`} value={replaceSource} onChange={setReplaceSource} />
          <input
            aria-label="Replacement note"
            value={replaceNote}
            onChange={(e) => setReplaceNote(e.target.value)}
            className={`${INPUT} ${INPUT_OK}`}
            placeholder="Optional note"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} data-testid={`confirm-replace-${kind}`} onClick={confirmReplace}>
              Confirm replacement
            </button>
            <button type="button" className={BUTTON} onClick={() => setReplaceOpen(false)}>
              Cancel replacement
            </button>
          </div>
        </div>
      )}
      {actionError && (
        <p className={ERROR_TEXT} role="alert">
          {actionError}
        </p>
      )}
      <HistoryList kind={kind} history={history} format={(v) => format(v as T)} />
    </fieldset>
  );
}

function ProjectTypeMeasureBlock({
  draft,
  errors,
  onChange,
}: {
  draft: ProspectDraft;
  errors: DraftErrors;
  onChange: (patch: Partial<ProspectDraft>) => void;
}) {
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replaceValue, setReplaceValue] = useState<ProjectType | ''>('');
  const [replaceSource, setReplaceSource] = useState<MeasurementSourceKind | ''>('contractor_entered');
  const [actionError, setActionError] = useState<string | null>(null);
  const today = localIsoDate();
  const current: DualMeasurement<ProjectType> = {
    preliminary:
      draft.estimatorProjectType && isEstimatorProjectType(draft.estimatorProjectType)
        ? {
            value: draft.estimatorProjectType,
            source: draft.estimatorProjectTypeSource || 'contractor_entered',
            ...(draft.estimatorProjectTypeConfidence ? { confidence: draft.estimatorProjectTypeConfidence } : {}),
            ...(draft.estimatorProjectTypeNote.trim() ? { note: draft.estimatorProjectTypeNote.trim() } : {}),
          }
        : undefined,
    verified: draft.estimatorProjectTypeVerified,
    verifiedHistory: draft.estimatorProjectTypeHistory,
  };
  const apply = (measure: DualMeasurement<ProjectType> | undefined): Partial<ProspectDraft> => ({
    estimatorProjectType: measure?.preliminary?.value || '',
    estimatorProjectTypeSource: measure?.preliminary?.source || '',
    estimatorProjectTypeConfidence: measure?.preliminary?.confidence || '',
    estimatorProjectTypeNote: measure?.preliminary?.note || '',
    estimatorProjectTypeVerified: measure?.verified,
    estimatorProjectTypeHistory: measure?.verifiedHistory,
  });

  return (
    <fieldset className="space-y-2 rounded-lg border border-slate-200 p-3 dark:border-slate-700" data-testid="measure-estimatorProjectType">
      <legend className={LABEL}>Estimator project type</legend>
      <p className={HINT}>
        Optional. This is the estimator ProjectType, not property type and not the research label. Commercial does not mean office.
      </p>
      <p className="text-xs font-medium text-slate-700 dark:text-slate-200" data-testid="measure-estimatorProjectType-status">
        {draft.estimatorProjectTypeVerified ? 'Verified' : draft.estimatorProjectType ? 'Preliminary' : 'Missing'}
      </p>
      <label className={LABEL} htmlFor="pf-estimatorProjectType">
        Preliminary estimator project type
      </label>
      <select
        id="pf-estimatorProjectType"
        name="estimatorProjectType"
        value={draft.estimatorProjectType}
        onChange={(e) => onChange({ estimatorProjectType: e.target.value as ProjectType | '' })}
        aria-invalid={errors.estimatorProjectType ? true : undefined}
        className={`${INPUT} ${errors.estimatorProjectType ? INPUT_ERROR : INPUT_OK}`}
      >
        <option value="">Not chosen yet</option>
        {ESTIMATOR_PROJECT_TYPES.map((type) => (
          <option key={type} value={type}>
            {getProjectTypeDisplay(type)}
          </option>
        ))}
      </select>
      {errors.estimatorProjectType && <p className={ERROR_TEXT}>{errors.estimatorProjectType}</p>}
      <div className="grid gap-2 sm:grid-cols-2">
        <SourceSelect
          id="pf-estimatorProjectTypeSource"
          value={draft.estimatorProjectTypeSource}
          onChange={(next) => onChange({ estimatorProjectTypeSource: next })}
        />
        <ConfidenceSelect
          id="pf-estimatorProjectTypeConfidence"
          value={draft.estimatorProjectTypeConfidence}
          onChange={(next) => onChange({ estimatorProjectTypeConfidence: next })}
        />
      </div>
      <label className={LABEL} htmlFor="pf-estimatorProjectTypeNote">
        Measurement note
      </label>
      <input
        id="pf-estimatorProjectTypeNote"
        value={draft.estimatorProjectTypeNote}
        onChange={(e) => onChange({ estimatorProjectTypeNote: e.target.value })}
        className={`${INPUT} ${INPUT_OK}`}
        autoComplete="off"
      />
      {draft.estimatorProjectTypeVerified && (
        <p className="text-sm text-slate-800 dark:text-slate-100" data-testid="measure-estimatorProjectType-verified">
          Verified {getProjectTypeDisplay(draft.estimatorProjectTypeVerified.value)} ·{' '}
          {MEASUREMENT_SOURCE_LABELS[draft.estimatorProjectTypeVerified.source]} · {draft.estimatorProjectTypeVerified.verifiedAt}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {!draft.estimatorProjectTypeVerified && (
          <button
            type="button"
            className={BUTTON}
            data-testid="mark-verified-estimatorProjectType"
            onClick={() => {
              if (!isEstimatorProjectType(draft.estimatorProjectType)) {
                setActionError('Choose a preliminary estimator project type before marking it verified.');
                return;
              }
              onChange(apply(markVerified(current, today, current.preliminary)));
              setActionError(null);
            }}
          >
            Mark verified
          </button>
        )}
        {draft.estimatorProjectTypeVerified && (
          <>
            <button type="button" className={BUTTON} data-testid="replace-verified-estimatorProjectType" onClick={() => setReplaceOpen(true)}>
              Replace verified
            </button>
            <button
              type="button"
              className={BUTTON}
              data-testid="unverify-estimatorProjectType"
              onClick={() => {
                onChange(apply(returnVerifiedToUnverified(current, today)));
                setReplaceOpen(false);
              }}
            >
              Return to unverified
            </button>
          </>
        )}
      </div>
      {replaceOpen && (
        <div className="space-y-2 rounded-lg bg-slate-50 p-2 dark:bg-slate-900" data-testid="replace-panel-estimatorProjectType">
          <select
            aria-label="Replacement estimator project type"
            value={replaceValue}
            onChange={(e) => setReplaceValue(e.target.value as ProjectType | '')}
            className={`${INPUT} ${INPUT_OK}`}
          >
            <option value="">Choose…</option>
            {ESTIMATOR_PROJECT_TYPES.map((type) => (
              <option key={type} value={type}>
                {getProjectTypeDisplay(type)}
              </option>
            ))}
          </select>
          <SourceSelect id="pf-estimatorProjectType-replace-source" value={replaceSource} onChange={setReplaceSource} />
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON}
              data-testid="confirm-replace-estimatorProjectType"
              onClick={() => {
                if (!isEstimatorProjectType(replaceValue)) {
                  setActionError('Choose a replacement estimator project type.');
                  return;
                }
                onChange(apply(replaceVerified(current, { value: replaceValue, source: replaceSource || 'contractor_entered' }, today)));
                setReplaceOpen(false);
                setActionError(null);
              }}
            >
              Confirm replacement
            </button>
            <button type="button" className={BUTTON} onClick={() => setReplaceOpen(false)}>
              Cancel replacement
            </button>
          </div>
        </div>
      )}
      {actionError && (
        <p className={ERROR_TEXT} role="alert">
          {actionError}
        </p>
      )}
      <HistoryList kind="estimatorProjectType" history={draft.estimatorProjectTypeHistory} format={(v) => getProjectTypeDisplay(String(v))} />
    </fieldset>
  );
}

function SourceSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: MeasurementSourceKind | '';
  onChange: (value: MeasurementSourceKind | '') => void;
}) {
  return (
    <div>
      <label className={LABEL} htmlFor={id}>
        Measurement source
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as MeasurementSourceKind | '')} className={`${INPUT} ${INPUT_OK}`}>
        <option value="">Contractor entered</option>
        {MEASUREMENT_SOURCE_KINDS.filter((kind) => kind !== 'legacy_unspecified' || value === 'legacy_unspecified').map((kind) => (
          <option key={kind} value={kind}>
            {MEASUREMENT_SOURCE_LABELS[kind]}
          </option>
        ))}
      </select>
    </div>
  );
}

function ConfidenceSelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: MeasurementConfidence | '';
  onChange: (value: MeasurementConfidence | '') => void;
}) {
  return (
    <div>
      <label className={LABEL} htmlFor={id}>
        Confidence (does not verify)
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as MeasurementConfidence | '')} className={`${INPUT} ${INPUT_OK}`}>
        <option value="">Not set</option>
        {MEASUREMENT_CONFIDENCES.map((level) => (
          <option key={level} value={level}>
            {level}
          </option>
        ))}
      </select>
    </div>
  );
}

function HistoryList({
  kind,
  history,
  format,
}: {
  kind: Kind;
  history?: VerifiedHistoryEntry<unknown>[];
  format: (value: unknown) => string;
}) {
  if (!history || history.length === 0) return null;
  return (
    <div data-testid={`verified-history-${kind}`}>
      <p className={LABEL}>Previous verified values</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-slate-800 dark:text-slate-100">
        {history.map((entry, index) => (
          <li key={`${entry.recordedAt}-${index}`}>
            {format(entry.value)} · {MEASUREMENT_SOURCE_LABELS[entry.source]} · verified {entry.verifiedAt} · {entry.reason}
            {entry.note ? ` · ${entry.note}` : ''}
          </li>
        ))}
      </ul>
    </div>
  );
}
