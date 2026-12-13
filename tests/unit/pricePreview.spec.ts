import { test, expect } from '@playwright/test';
import { calculateEstimate } from '../../src/lib/estimator';
import { SALES_TAX_RATE } from '../../src/lib/salesTax';
import { WINDOW_QUOTE_INPUTS } from '../../src/lib/prospects/estimateHandoff';
import {
  DEMO_NOT_PRICED_LABEL,
  NEEDS_MEASUREMENTS_LABEL,
  PRICE_ESTIMATES_EMPTY_STATE,
  markerPricePreviewFromProspect,
  prospectPricePreview,
} from '../../src/lib/prospects/pricePreview';
import type { ManualProspect } from '../../src/lib/prospects/types';
import type { FormData } from '../../src/lib/types';

function base(overrides: Partial<ManualProspect> = {}): ManualProspect {
  return {
    kind: 'manual',
    id: 'mp-preview',
    dataOrigin: 'manual',
    propertyType: 'commercial',
    address: { line1: '120 N Elm St', city: 'Greensboro', state: 'NC', zip: '27401' },
    source: { type: 'site_visit', note: 'Walkthrough' },
    researchedAt: '2026-10-01',
    status: 'ready_to_quote',
    referenceUrls: [],
    name: 'Elm Street Lofts',
    createdAt: '2026-10-01T12:00:00.000Z',
    updatedAt: '2026-10-01T12:00:00.000Z',
    ...overrides,
  };
}

/** Complete window inputs — explicit split only; research windowCount alone must not price. */
const READY_WINDOW: Partial<ManualProspect> = {
  cleaningOpportunities: { primary: 'window_cleaning' },
  standardWindows: 18,
  largeWindows: 2,
  highAccessWindows: 0,
  windowServiceSides: 'interior_exterior',
  distanceFromOffice: 15,
};

function expectedWindowTotal(prospect: ManualProspect): number {
  const form: FormData = {
    projectType: 'office',
    cleaningType: 'window_cleaning_only',
    squareFootage: 0,
    hasVCT: false,
    vctSquareFootage: 0,
    distanceFromOffice: prospect.distanceFromOffice!,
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
    numberOfWindows: prospect.standardWindows!,
    numberOfLargeWindows: prospect.largeWindows!,
    numberOfHighAccessWindows: prospect.highAccessWindows!,
    windowCustomerType: 'commercial',
    windowServiceSides: prospect.windowServiceSides,
    windowCondition: 'standard',
    numberOfDisplayCases: 0,
  };
  return calculateEstimate(form, SALES_TAX_RATE).totalPrice;
}

test.describe('prospectPricePreview (Stage A window only)', () => {
  test('ready window opportunity returns calculator total matching calculateEstimate', () => {
    const prospect = base(READY_WINDOW);
    const preview = prospectPricePreview(prospect);
    expect(preview).toMatchObject({
      status: 'ready',
      opportunity: 'window_cleaning',
      label: 'Calculated estimate preview',
    });
    expect(preview.amount).toBe(expectedWindowTotal(prospect));
    expect(markerPricePreviewFromProspect(prospect)).toEqual({
      status: 'ready',
      amount: preview.amount,
    });
  });

  test('research windowCount without an explicit split stays incomplete', () => {
    const prospect = base({
      cleaningOpportunities: { primary: 'window_cleaning' },
      windowCount: 40,
      countConfidence: 'medium',
      windowServiceSides: 'exterior',
      distanceFromOffice: 10,
      // no standard/large/highAccess split
    });
    const preview = prospectPricePreview(prospect);
    expect(preview.status).toBe('incomplete');
    expect(preview.missing).toContain(WINDOW_QUOTE_INPUTS.windowSplit);
    expect(preview.amount).toBeUndefined();
    expect(markerPricePreviewFromProspect(prospect)).toEqual({
      status: 'incomplete',
      missing: preview.missing,
    });
  });

  test('empty-state and non-dollar map labels stay fixed copy (no invented prices)', () => {
    expect(PRICE_ESTIMATES_EMPTY_STATE).toBe(
      'No price estimates available yet. Properties need the required measurements and opportunity details before an estimate can appear.'
    );
    expect(NEEDS_MEASUREMENTS_LABEL).toBe('Needs measurements');
    expect(DEMO_NOT_PRICED_LABEL).toBe('Demo · not priced');
    expect(PRICE_ESTIMATES_EMPTY_STATE).not.toMatch(/\$/);
    expect(NEEDS_MEASUREMENTS_LABEL).not.toMatch(/\$/);
    expect(DEMO_NOT_PRICED_LABEL).not.toMatch(/\$/);
  });

  test('lists each missing window input when primary is window_cleaning', () => {
    const prospect = base({ cleaningOpportunities: { primary: 'window_cleaning' } });
    const preview = prospectPricePreview(prospect);
    expect(preview.status).toBe('incomplete');
    expect(preview.missing).toEqual(
      expect.arrayContaining([
        WINDOW_QUOTE_INPUTS.sides,
        WINDOW_QUOTE_INPUTS.windowSplit,
        WINDOW_QUOTE_INPUTS.distance,
      ])
    );
    // commercial propertyType supplies customer type via handoff
    expect(preview.missing).not.toContain(WINDOW_QUOTE_INPUTS.customerType);
  });

  test('unset Cleaning Opportunity is incomplete, not a invented price', () => {
    const preview = prospectPricePreview(base({ ...READY_WINDOW, cleaningOpportunities: undefined }));
    expect(preview.status).toBe('incomplete');
    expect(preview.amount).toBeUndefined();
    expect(preview.missing?.join(' ')).toMatch(/Cleaning Opportunity/i);
  });

  test('non-window Cleaning Opportunity is unavailable (Stage A)', () => {
    for (const kind of ['final_cleaning', 'vct_only', 'pressure_washing', 'janitorial'] as const) {
      const preview = prospectPricePreview(
        base({ ...READY_WINDOW, cleaningOpportunities: { primary: kind }, squareFootage: 8000 })
      );
      expect(preview.status, kind).toBe('unavailable');
      expect(preview.amount, kind).toBeUndefined();
      expect(preview.opportunity, kind).toBe(kind);
      expect(markerPricePreviewFromProspect(base({ cleaningOpportunities: { primary: kind } }))).toEqual({
        status: 'none',
      });
    }
  });

  test('unclassified prospects are unavailable and never priced', () => {
    const preview = prospectPricePreview(
      base({ ...READY_WINDOW, propertyType: 'unclassified' })
    );
    expect(preview.status).toBe('unavailable');
    expect(preview.amount).toBeUndefined();
    expect(markerPricePreviewFromProspect(base({ ...READY_WINDOW, propertyType: 'unclassified' }))).toEqual({
      status: 'none',
    });
  });

  test('preliminaryPrice research band does not become the calculator amount', () => {
    const prospect = base({
      cleaningOpportunities: { primary: 'window_cleaning' },
      preliminaryPrice: { low: 100, high: 200 },
      // incomplete for calculator
    });
    const preview = prospectPricePreview(prospect);
    expect(preview.status).toBe('incomplete');
    expect(preview.amount).toBeUndefined();
  });

  test('construction window prospect stays incomplete without customer type (never invented)', () => {
    const withoutCustomer = base({
      ...READY_WINDOW,
      propertyType: 'construction',
    });
    expect(prospectPricePreview(withoutCustomer).status).toBe('incomplete');
    expect(prospectPricePreview(withoutCustomer).missing).toContain(WINDOW_QUOTE_INPUTS.customerType);
  });
});
