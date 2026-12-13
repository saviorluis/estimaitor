/**
 * Calculator-driven estimate preview for prospects.
 * Stage A: window Cleaning Opportunity only. Never invents measurements or rates.
 * Preview totals are ephemeral — never written onto the prospect record.
 */

import { calculateEstimate } from '../estimator';
import { SALES_TAX_RATE } from '../salesTax';
import type { FormData } from '../types';
import {
  buildDraftEstimateHandoff,
  missingWindowQuoteInputs,
  primaryCleaningOpportunity,
  quoteHandoffBlockReason,
} from './estimateHandoff';
import type { CleaningOpportunityKind, ManualProspect } from './types';
import { CLEANING_OPPORTUNITY_LABELS } from './types';

export type PricePreviewStatus = 'ready' | 'incomplete' | 'unavailable';

/** Compact shape for MapMarker / future pin labels. */
export type MarkerPricePreview =
  | { status: 'ready'; amount: number }
  | { status: 'incomplete'; missing?: string[] }
  | { status: 'none' };

/** Map empty-state copy when price estimates are on but no visible pin is ready. */
export const PRICE_ESTIMATES_EMPTY_STATE =
  'No price estimates available yet. Properties need the required measurements and opportunity details before an estimate can appear.';

/** Non-dollar chip for window-eligible pins that still need calculator inputs. */
export const NEEDS_MEASUREMENTS_LABEL = 'Needs measurements';

/** Non-dollar chip for sample/demo pins (never calculator-priced). */
export const DEMO_NOT_PRICED_LABEL = 'Demo · not priced';

export interface ProspectPricePreview {
  status: PricePreviewStatus;
  /** Calculator total (with markup + sales tax) when status is ready. */
  amount?: number;
  /** Human-readable missing inputs when incomplete. */
  missing?: string[];
  /** Primary opportunity this preview considered, when set. */
  opportunity?: CleaningOpportunityKind;
  /** Short UI label. */
  label: string;
}

const CLEANING_OPPORTUNITY_MISSING = 'Cleaning Opportunity (choose a primary service)';

/** Minimal form skeleton for window-only calculator calls. Unknown job knobs stay at estimator defaults. */
function windowPreviewForm(prospect: ManualProspect): FormData {
  const handoff = buildDraftEstimateHandoff(prospect, 'window_cleaning');
  const split = handoff.windowCounts!;
  return {
    projectType: 'office',
    cleaningType: 'window_cleaning_only',
    squareFootage: 0,
    hasVCT: false,
    vctSquareFootage: 0,
    distanceFromOffice: handoff.distanceFromOffice!,
    gasPrice: 3.5,
    applyMarkup: true,
    stayingOvernight: false,
    numberOfNights: 1,
    numberOfCleaners: 3,
    urgencyLevel: 1,
    needsPressureWashing: false,
    pressureWashingServices: [],
    pressureWashingArea: 0,
    pressureWashingType: 'soft_wash',
    needsWindowCleaning: false,
    numberOfWindows: split.standard,
    numberOfLargeWindows: split.large,
    numberOfHighAccessWindows: split.highAccess,
    windowCustomerType: handoff.windowCustomerType,
    windowServiceSides: handoff.windowServiceSides,
    windowCondition: 'standard',
    numberOfDisplayCases: 0,
  };
}

/**
 * Returns a calculator-backed preview for a manual prospect.
 * Window Cleaning Opportunity only in Stage A; other services are unavailable (not invented).
 */
export function prospectPricePreview(
  prospect: ManualProspect,
  salesTaxRate: number = SALES_TAX_RATE
): ProspectPricePreview {
  const blocked = quoteHandoffBlockReason(prospect);
  if (blocked) {
    return {
      status: 'unavailable',
      label: 'Estimate preview unavailable until this prospect is classified',
    };
  }

  const primary = primaryCleaningOpportunity(prospect);
  if (!primary) {
    return {
      status: 'incomplete',
      missing: [CLEANING_OPPORTUNITY_MISSING],
      label: 'Needs inputs for preview',
    };
  }

  if (primary !== 'window_cleaning') {
    return {
      status: 'unavailable',
      opportunity: primary,
      label: `Calculator preview not available yet for ${CLEANING_OPPORTUNITY_LABELS[primary]}`,
    };
  }

  const handoff = buildDraftEstimateHandoff(prospect, 'window_cleaning');
  const missing = missingWindowQuoteInputs(handoff);
  if (missing.length > 0) {
    return {
      status: 'incomplete',
      opportunity: primary,
      missing,
      label: 'Needs inputs for preview',
    };
  }

  const estimate = calculateEstimate(windowPreviewForm(prospect), salesTaxRate);
  return {
    status: 'ready',
    opportunity: primary,
    amount: estimate.totalPrice,
    label: 'Calculated estimate preview',
  };
}

/** Map-pin companion for SampleMap / future adapters. Sample and non-manual records stay `none`. */
export function markerPricePreviewFromProspect(prospect: ManualProspect): MarkerPricePreview {
  const preview = prospectPricePreview(prospect);
  if (preview.status === 'ready' && typeof preview.amount === 'number' && Number.isFinite(preview.amount)) {
    return { status: 'ready', amount: preview.amount };
  }
  if (preview.status === 'incomplete') {
    return preview.missing && preview.missing.length > 0
      ? { status: 'incomplete', missing: preview.missing }
      : { status: 'incomplete' };
  }
  return { status: 'none' };
}
