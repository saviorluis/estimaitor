/**
 * Dual preliminary/verified measurements for prospect pricing inputs.
 * Source and confidence never auto-verify. History is append-only.
 * Resolver never invents defaults.
 */

import type { ProjectType } from '@/lib/types';
import {
  ESTIMATOR_PROJECT_TYPES,
  MEASUREMENT_CONFIDENCES,
  MEASUREMENT_SOURCE_KINDS,
  type DualMeasurement,
  type ManualProspect,
  type MeasurementConfidence,
  type MeasurementSourceKind,
  type PricingMeasurement,
  type VerifiedHistoryEntry,
  type VerifiedMeasurement,
} from './types';

const isIsoDate = (value: unknown) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const includes = (list: readonly string[], value: unknown) => typeof value === 'string' && list.includes(value);

/** Square footage used for pricing inputs. Integers only. */
export const SQUARE_FOOTAGE_RANGE = { min: 100, max: 1_000_000 } as const;
/** One-way miles from the office. */
export const OFFICE_DISTANCE_RANGE = { min: 0, max: 500 } as const;

export type MeasurementKind = 'squareFootage' | 'estimatorProjectType' | 'officeDistance';

export interface ResolvedMeasurement<T> {
  value: T;
  tier: 'verified' | 'preliminary';
  source: MeasurementSourceKind;
  slot: 'verified' | 'preliminary' | 'legacy';
}

export interface ResolvedPricingInputs {
  squareFootage?: ResolvedMeasurement<number>;
  estimatorProjectType?: ResolvedMeasurement<ProjectType>;
  officeDistance?: ResolvedMeasurement<number>;
}

export function isSquareFootageInRange(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= SQUARE_FOOTAGE_RANGE.min && value <= SQUARE_FOOTAGE_RANGE.max;
}

export function isOfficeDistanceInRange(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= OFFICE_DISTANCE_RANGE.min && value <= OFFICE_DISTANCE_RANGE.max;
}

export function isEstimatorProjectType(value: unknown): value is ProjectType {
  return includes(ESTIMATOR_PROJECT_TYPES, value);
}

function compactMeasurement<T>(measurement: PricingMeasurement<T>): PricingMeasurement<T> {
  const next: PricingMeasurement<T> = { value: measurement.value, source: measurement.source };
  if (measurement.confidence) next.confidence = measurement.confidence;
  if (measurement.note) next.note = measurement.note;
  return next;
}

function compactVerified<T>(measurement: VerifiedMeasurement<T>): VerifiedMeasurement<T> {
  return { ...compactMeasurement(measurement), verifiedAt: measurement.verifiedAt };
}

function compactHistoryEntry<T>(entry: VerifiedHistoryEntry<T>): VerifiedHistoryEntry<T> {
  const next: VerifiedHistoryEntry<T> = {
    value: entry.value,
    source: entry.source,
    verifiedAt: entry.verifiedAt,
    recordedAt: entry.recordedAt,
    reason: entry.reason,
  };
  if (entry.note) next.note = entry.note;
  return next;
}

/** Drops empty slots. History is kept even when both current slots are empty. */
export function compactDualMeasurement<T>(measure: DualMeasurement<T> | undefined): DualMeasurement<T> | undefined {
  if (!measure) return undefined;
  const next: DualMeasurement<T> = {};
  if (measure.preliminary) next.preliminary = compactMeasurement(measure.preliminary);
  if (measure.verified) next.verified = compactVerified(measure.verified);
  if (measure.verifiedHistory && measure.verifiedHistory.length > 0) {
    next.verifiedHistory = measure.verifiedHistory.map(compactHistoryEntry);
  }
  if (!next.preliminary && !next.verified && !next.verifiedHistory) return undefined;
  return next;
}

function cloneHistory<T>(history: VerifiedHistoryEntry<T>[] | undefined): VerifiedHistoryEntry<T>[] | undefined {
  return history?.map((entry) => ({ ...entry }));
}

function withSlots<T>(
  current: DualMeasurement<T> | undefined,
  patch: Partial<DualMeasurement<T>>
): DualMeasurement<T> {
  const next: DualMeasurement<T> = {};
  const preliminary = patch.preliminary !== undefined ? patch.preliminary : current?.preliminary;
  const verified = patch.verified !== undefined ? patch.verified : current?.verified;
  const history = patch.verifiedHistory !== undefined ? patch.verifiedHistory : cloneHistory(current?.verifiedHistory);
  if (preliminary) next.preliminary = compactMeasurement(preliminary);
  if (verified) next.verified = compactVerified(verified);
  if (history && history.length > 0) next.verifiedHistory = history.map(compactHistoryEntry);
  return next;
}

/** Write preliminary only. Never modifies verified or verifiedHistory. */
export function enterPreliminary<T>(
  current: DualMeasurement<T> | undefined,
  measurement: PricingMeasurement<T>
): DualMeasurement<T> {
  return withSlots(current, { preliminary: measurement });
}

/** Replace preliminary only. Never modifies verified or verifiedHistory. */
export function editPreliminary<T>(
  current: DualMeasurement<T> | undefined,
  measurement: PricingMeasurement<T>
): DualMeasurement<T> {
  return enterPreliminary(current, measurement);
}

export function clearPreliminary<T>(current: DualMeasurement<T> | undefined): DualMeasurement<T> | undefined {
  if (!current) return undefined;
  const next: DualMeasurement<T> = {};
  if (current.verified) next.verified = compactVerified(current.verified);
  if (current.verifiedHistory && current.verifiedHistory.length > 0) {
    next.verifiedHistory = cloneHistory(current.verifiedHistory);
  }
  return compactDualMeasurement(next);
}

function appendHistory<T>(
  current: DualMeasurement<T>,
  reason: VerifiedHistoryEntry<T>['reason'],
  recordedAt: string
): VerifiedHistoryEntry<T>[] {
  const verified = current.verified;
  if (!verified) return cloneHistory(current.verifiedHistory) || [];
  const entry: VerifiedHistoryEntry<T> = {
    value: verified.value,
    source: verified.source,
    verifiedAt: verified.verifiedAt,
    recordedAt,
    reason,
  };
  if (verified.note) entry.note = verified.note;
  return [...(cloneHistory(current.verifiedHistory) || []), entry];
}

/**
 * Copy the current preliminary (or supplied measurement) into verified.
 * Keeps preliminary. Appends history only when a current verified value is displaced.
 */
export function markVerified<T>(
  current: DualMeasurement<T> | undefined,
  verifiedAt: string,
  measurement?: PricingMeasurement<T>
): DualMeasurement<T> {
  const source = measurement || current?.preliminary;
  if (!source) throw new Error('A measurement value is required before it can be marked verified.');
  const verified: VerifiedMeasurement<T> = { ...compactMeasurement(source), verifiedAt };
  if (current?.verified) {
    return {
      ...withSlots(current, { preliminary: current.preliminary || source, verified }),
      verifiedHistory: appendHistory(current, 'replaced', verifiedAt),
    };
  }
  return withSlots(current, { preliminary: current?.preliminary || source, verified });
}

/** Append the current verified measurement, then write a new verified value. Preliminary unchanged. */
export function replaceVerified<T>(
  current: DualMeasurement<T> | undefined,
  measurement: PricingMeasurement<T>,
  verifiedAt: string,
  recordedAt: string = verifiedAt
): DualMeasurement<T> {
  if (!current?.verified) throw new Error('There is no verified measurement to replace.');
  const verified: VerifiedMeasurement<T> = { ...compactMeasurement(measurement), verifiedAt };
  return {
    ...withSlots(current, { verified }),
    verifiedHistory: appendHistory(current, 'replaced', recordedAt),
  };
}

/** Append the current verified measurement, then clear verified. Preliminary remains. */
export function returnVerifiedToUnverified<T>(
  current: DualMeasurement<T> | undefined,
  recordedAt: string
): DualMeasurement<T> {
  if (!current?.verified) throw new Error('There is no verified measurement to return to unverified.');
  const next: DualMeasurement<T> = {
    verifiedHistory: appendHistory(current, 'unverified', recordedAt),
  };
  if (current.preliminary) next.preliminary = compactMeasurement(current.preliminary);
  return next;
}

function resolveSlot<T>(
  measure: DualMeasurement<T> | undefined,
  inRange: (value: unknown) => value is T
): ResolvedMeasurement<T> | undefined {
  if (measure?.verified && inRange(measure.verified.value)) {
    return {
      value: measure.verified.value,
      tier: 'verified',
      source: measure.verified.source,
      slot: 'verified',
    };
  }
  if (measure?.preliminary && inRange(measure.preliminary.value)) {
    return {
      value: measure.preliminary.value,
      tier: 'preliminary',
      source: measure.preliminary.source,
      slot: 'preliminary',
    };
  }
  return undefined;
}

function resolveWithLegacyNumber(
  measure: DualMeasurement<number> | undefined,
  legacy: number | undefined,
  inRange: (value: unknown) => value is number
): ResolvedMeasurement<number> | undefined {
  const fromSlots = resolveSlot(measure, inRange);
  if (fromSlots) return fromSlots;
  if (inRange(legacy)) {
    return { value: legacy, tier: 'preliminary', source: 'legacy_unspecified', slot: 'legacy' };
  }
  return undefined;
}

/**
 * Authoritative read for dual measurements.
 * Verified in range, else preliminary in range, else matching legacy number as preliminary.
 * Estimator ProjectType has no legacy fallback and never reads propertyType or researchProjectType.
 */
export function resolvePricingInputs(prospect: ManualProspect): ResolvedPricingInputs {
  const resolved: ResolvedPricingInputs = {};
  const squareFootage = resolveWithLegacyNumber(
    prospect.squareFootageMeasure,
    prospect.squareFootage,
    isSquareFootageInRange
  );
  if (squareFootage) resolved.squareFootage = squareFootage;
  const estimatorProjectType = resolveSlot(prospect.estimatorProjectTypeMeasure, isEstimatorProjectType);
  if (estimatorProjectType) resolved.estimatorProjectType = estimatorProjectType;
  const officeDistance = resolveWithLegacyNumber(
    prospect.officeDistanceMeasure,
    prospect.distanceFromOffice,
    isOfficeDistanceInRange
  );
  if (officeDistance) resolved.officeDistance = officeDistance;
  return resolved;
}

/** Best available in-range number: verified, else preliminary, else in-range legacy. */
export function bestAvailableNumber(
  measure: DualMeasurement<number> | undefined,
  legacy: number | undefined,
  inRange: (value: unknown) => value is number
): number | undefined {
  return resolveWithLegacyNumber(measure, measure ? undefined : legacy, inRange)?.value;
}

/**
 * Write legacy squareFootage / distanceFromOffice from the best available in-range slot.
 * In-range dual values still write through. An out-of-range stored squareFootage is kept
 * when no valid replacement is present, so legacy data is not discarded.
 * Legacy-only records keep their existing numbers.
 */
export function applyLegacyWriteThrough(prospect: ManualProspect): ManualProspect {
  const next = { ...prospect };
  if (next.squareFootageMeasure) {
    const value = bestAvailableNumber(next.squareFootageMeasure, undefined, isSquareFootageInRange);
    if (value !== undefined) next.squareFootage = value;
    else if (!(typeof next.squareFootage === 'number' && Number.isFinite(next.squareFootage) && !isSquareFootageInRange(next.squareFootage))) {
      delete next.squareFootage;
    }
  }
  if (next.officeDistanceMeasure) {
    const value = bestAvailableNumber(next.officeDistanceMeasure, undefined, isOfficeDistanceInRange);
    if (value === undefined) delete next.distanceFromOffice;
    else next.distanceFromOffice = value;
  }
  return next;
}

export function isOutOfRangeLegacySquareFootage(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && !isSquareFootageInRange(value);
}

function isOptionalNote(value: unknown) {
  return value === undefined || typeof value === 'string';
}

function isPricingMeasurement(value: unknown, valueOk: (v: unknown) => boolean): value is PricingMeasurement<unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const m = value as Record<string, unknown>;
  if (!valueOk(m.value) || !includes(MEASUREMENT_SOURCE_KINDS, m.source)) return false;
  if (m.confidence !== undefined && !includes(MEASUREMENT_CONFIDENCES, m.confidence)) return false;
  if (!isOptionalNote(m.note)) return false;
  return true;
}

function isVerifiedMeasurement(value: unknown, valueOk: (v: unknown) => boolean): value is VerifiedMeasurement<unknown> {
  if (!isPricingMeasurement(value, valueOk)) return false;
  return isIsoDate((value as VerifiedMeasurement<unknown>).verifiedAt);
}

function isHistoryEntry(value: unknown, valueOk: (v: unknown) => boolean): value is VerifiedHistoryEntry<unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const e = value as Record<string, unknown>;
  if (!valueOk(e.value) || !includes(MEASUREMENT_SOURCE_KINDS, e.source)) return false;
  if (!isIsoDate(e.verifiedAt) || !isIsoDate(e.recordedAt)) return false;
  if (e.reason !== 'replaced' && e.reason !== 'unverified') return false;
  if (!isOptionalNote(e.note)) return false;
  return true;
}

export function isDualMeasurement(value: unknown, valueOk: (v: unknown) => boolean): value is DualMeasurement<unknown> {
  if (value === undefined) return true;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const m = value as Record<string, unknown>;
  if (m.preliminary !== undefined && !isPricingMeasurement(m.preliminary, valueOk)) return false;
  if (m.verified !== undefined && !isVerifiedMeasurement(m.verified, valueOk)) return false;
  if (m.verifiedHistory !== undefined) {
    if (!Array.isArray(m.verifiedHistory) || !m.verifiedHistory.every((entry) => isHistoryEntry(entry, valueOk))) {
      return false;
    }
  }
  return true;
}

export function isSquareFootageValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function isOfficeDistanceValue(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function measurementConfidence(value: string): MeasurementConfidence | undefined {
  return includes(MEASUREMENT_CONFIDENCES, value) ? (value as MeasurementConfidence) : undefined;
}

export function measurementSource(value: string): MeasurementSourceKind | undefined {
  return includes(MEASUREMENT_SOURCE_KINDS, value) ? (value as MeasurementSourceKind) : undefined;
}
