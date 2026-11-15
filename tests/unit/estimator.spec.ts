import { test, expect } from '@playwright/test';
import { calculateEstimate } from '../../src/lib/estimator';
import { calculateHourlyTravelFee, calculateMobilizationFee } from '../../src/lib/constants';
import { getSalesTaxRate } from '../../src/lib/salesTax';
import {
  getQuotePreTaxSubtotal,
  getAdjustedQuotePreTaxSubtotal,
  isQuoteBelowCost,
  roundToCents,
  getQuoteDocumentAmounts,
  getEstimateDisplayTotals,
  formatCurrency,
  formatProjectAddress,
} from '../../src/lib/utils';
import type { FormData } from '../../src/lib/types';

/**
 * Expected values are worked out by hand from the published rate rules
 * (base $0.18/sq ft x project x cleaning multiplier, $99 scheduling + $99 invoicing,
 * size/complexity mobilization, hourly travel buckets, 20% markup, home-state tax),
 * written as literal arithmetic so a rate change in src/lib/constants.ts fails loudly.
 */

const NC_TAX = 0.07;

function form(overrides: Partial<FormData>): FormData {
  return {
    projectType: 'office',
    cleaningType: 'final',
    squareFootage: 5000,
    hasVCT: false,
    vctSquareFootage: 0,
    distanceFromOffice: 20,
    gasPrice: 3.5,
    applyMarkup: true,
    numberOfCleaners: 3,
    urgencyLevel: 1,
    stayingOvernight: false,
    numberOfNights: 1,
    needsPressureWashing: false,
    pressureWashingServices: [],
    pressureWashingArea: 0,
    pressureWashingType: 'soft_wash',
    needsWindowCleaning: false,
    numberOfWindows: 0,
    numberOfLargeWindows: 0,
    numberOfHighAccessWindows: 0,
    numberOfDisplayCases: 0,
    ...overrides,
  };
}

function totals(totalBeforeMarkup: number, taxRate = NC_TAX) {
  const markup = totalBeforeMarkup * 0.2;
  const salesTax = (totalBeforeMarkup + markup) * taxRate;
  return { totalBeforeMarkup, markup, salesTax, totalPrice: totalBeforeMarkup + markup + salesTax };
}

function expectMoney(actual: number, expected: number) {
  expect(actual).toBeCloseTo(expected, 6);
}

test.describe('Final cleaning calculator (src/lib/estimator.ts)', () => {
  test('office, final clean, 5,000 sq ft, 20 mi, NC tax', () => {
    const e = calculateEstimate(form({}), NC_TAX);
    const base = 5000 * 0.18 * 1.0 * 1.2; // office x final
    const travel = 100; // 20 mi one-way = 0.33 h -> first-hour bucket
    const fees = 99 + 99 + 250; // scheduling + invoicing + medium mobilization (2,501-10,000 sq ft)
    const t = totals(base + travel + fees);

    expectMoney(e.basePrice, 1080);
    expectMoney(e.travelCost, travel);
    expect(e.mobilizationFee).toBe(250);
    expectMoney(e.totalBeforeMarkup, t.totalBeforeMarkup);
    expectMoney(e.markup, t.markup);
    expectMoney(e.salesTax, t.salesTax);
    expectMoney(e.totalPrice, 2090.352);
    expectMoney(e.totalPrice, t.totalPrice);
    expect(e.salesTaxRate).toBe(0.07);
    expect(e.estimatedHours).toBe(6); // 5 h base x 1.0 office x 1.2 final
    expect(e.timeToCompleteInDays).toBe(1);
    expectMoney(e.pricePerSquareFoot, 2090.352 / 5000);
    expectMoney(getQuotePreTaxSubtotal(e), t.totalBeforeMarkup + t.markup);
  });

  test('restaurant rough+final with VCT carved out of building, windows, urgency 5, 60 mi', () => {
    const e = calculateEstimate(
      form({
        projectType: 'restaurant',
        cleaningType: 'rough_final',
        squareFootage: 3500,
        hasVCT: true,
        vctSquareFootage: 2000,
        distanceFromOffice: 60,
        urgencyLevel: 5,
        needsWindowCleaning: true,
        numberOfWindows: 10,
        numberOfLargeWindows: 4,
        numberOfHighAccessWindows: 2,
      }),
      NC_TAX
    );
    const principal = 3500 - 2000;
    const base = principal * 0.18 * 1.5 * 1.4; // restaurant x rough_final
    const vctRate = 2.2 - ((2000 - 1000) / 4000) * 0.7; // $2.20 -> $1.50 sliding scale
    const vct = 2000 * vctRate;
    const windows = 10 * 18 + 4 * 18 * 1.6 + 2 * 18 * 2.2;
    const travel = 200; // 60 mi one-way blends to 67.5 billable mi = 1.125 h -> 2 hour buckets
    const labor = (base + vct + travel + windows) * 1.16; // urgency 5
    const fees = 99 + 99 + 250;
    const t = totals(labor + fees);

    expect(e.principalSquareFootage).toBe(1500);
    expect(e.billedVctSquareFootage).toBe(2000);
    expectMoney(e.basePrice, 567);
    expectMoney(e.vctCost, 4050);
    expectMoney(e.windowCleaningCost, 374.4);
    expectMoney(e.travelCost, travel);
    expect(e.urgencyMultiplier).toBe(1.16);
    expectMoney(e.totalPrice, t.totalPrice);
    expectMoney(e.totalPrice, 8307.510816);
    // Hours: 1.5 h x 1.3 restaurant x 1.6 rough_final = 3.12 -> rounded up to 3.25,
    // + 20 window units / 5 per hour = 4 h, + 2,000 VCT sq ft / 400 per hour = 5 h
    expect(e.estimatedHours).toBe(12.25);
    expect(e.timeToCompleteInDays).toBe(2);
    expectMoney(e.pricePerSquareFoot, 8307.510816 / 3500);
  });

  test('VCT larger than the building is capped at building size', () => {
    const e = calculateEstimate(form({ hasVCT: true, vctSquareFootage: 8000 }), NC_TAX);
    expect(e.billedVctSquareFootage).toBe(5000);
    expect(e.principalSquareFootage).toBe(0);
    expectMoney(e.basePrice, 0);
    expectMoney(e.vctCost, 5000 * 1.5);
  });

  test('window cleaning only prices windows with no base cleaning', () => {
    const e = calculateEstimate(
      form({
        cleaningType: 'window_cleaning_only',
        squareFootage: 0,
        numberOfWindows: 30,
        numberOfLargeWindows: 10,
        numberOfHighAccessWindows: 5,
      }),
      NC_TAX
    );
    const windows = 30 * 18 + 10 * 18 * 1.6 + 5 * 18 * 2.2;
    // $1,026 of window labor clears the $150 window minimum, so there is no minimum charge.
    const t = totals(windows + 100 + 99 + 99);
    expectMoney(e.basePrice, 0);
    expectMoney(e.windowCleaningCost, 1026);
    expect(e.mobilizationFee).toBe(0);
    expectMoney(e.totalPrice, t.totalPrice);
    expectMoney(e.totalPrice, 1700.016);
    expect(e.estimatedHours).toBe(11); // (30 + 10x1.5 + 5x2) / 5 per hour
  });

  test('one side halves window labor and leaves production hours unchanged', () => {
    const counts = { numberOfWindows: 30, numberOfLargeWindows: 10, numberOfHighAccessWindows: 5 };
    const both = calculateEstimate(form({ cleaningType: 'window_cleaning_only', ...counts, windowServiceSides: 'interior_exterior' }), NC_TAX);
    const exterior = calculateEstimate(form({ cleaningType: 'window_cleaning_only', ...counts, windowServiceSides: 'exterior' }), NC_TAX);
    const interior = calculateEstimate(form({ cleaningType: 'window_cleaning_only', ...counts, windowServiceSides: 'interior' }), NC_TAX);
    expect(both.windowCleaningCost).toBe(1026);
    expect(exterior.windowCleaningCost).toBe(513);
    expect(interior.windowCleaningCost).toBe(513);
    expect(exterior.estimatedHours).toBe(both.estimatedHours);
    expect(interior.estimatedHours).toBe(11);
    expect(exterior.travelCost).toBe(both.travelCost);
    expect(exterior.schedulingFee).toBe(99);
    expect(exterior.invoicingFee).toBe(99);
  });

  test('poor condition is 15% of window labor after the side factor and before the floor', () => {
    const bothPoor = calculateEstimate(form({
      cleaningType: 'window_cleaning_only',
      windowServiceSides: 'interior_exterior',
      windowCondition: 'poor',
      numberOfWindows: 30,
      numberOfLargeWindows: 10,
      numberOfHighAccessWindows: 5,
    }), NC_TAX);
    expectMoney(bothPoor.windowCleaningCost, 1026 * 1.15);
    expect(bothPoor.mobilizationFee).toBe(0);

    const oneSidePoor = calculateEstimate(form({
      cleaningType: 'window_cleaning_only',
      windowServiceSides: 'exterior',
      windowCondition: 'poor',
      numberOfWindows: 5,
    }), NC_TAX);
    expectMoney(oneSidePoor.windowCleaningCost, 5 * 18 * 0.5 * 1.15);
    expectMoney(oneSidePoor.mobilizationFee, 150 - 5 * 18 * 0.5 * 1.15);
    expect(oneSidePoor.travelCost).toBe(100);
  });

  test('final cleaning window add-on ignores side and condition fields', () => {
    const windows = { needsWindowCleaning: true, numberOfWindows: 10, numberOfLargeWindows: 4, numberOfHighAccessWindows: 2 };
    const plain = calculateEstimate(form(windows), NC_TAX);
    const tagged = calculateEstimate(form({ ...windows, windowServiceSides: 'exterior', windowCondition: 'poor' }), NC_TAX);
    expectMoney(plain.windowCleaningCost, 10 * 18 + 4 * 18 * 1.6 + 2 * 18 * 2.2);
    expect(tagged.windowCleaningCost).toBe(plain.windowCleaningCost);
    expect(tagged.totalPrice).toBe(plain.totalPrice);
    expect(tagged.estimatedHours).toBe(plain.estimatedHours);
  });

  test('pressure washing ignores window side and condition fields', () => {
    const wash = { cleaningType: 'pressure_washing' as const, squareFootage: 0, pressureWashingArea: 1200, pressureWashingType: 'driveway' as const };
    const plain = calculateEstimate(form(wash), NC_TAX);
    const tagged = calculateEstimate(form({ ...wash, windowServiceSides: 'interior', windowCondition: 'poor', numberOfWindows: 20 }), NC_TAX);
    expect(tagged.totalPrice).toBe(plain.totalPrice);
    expect(tagged.windowCleaningCost).toBe(0);
    expect(tagged.pressureWashingCost).toBe(plain.pressureWashingCost);
  });

  test('home-state tax comes from Settings: OR (no sales tax) vs NC', () => {
    expect(getSalesTaxRate('NC')).toBe(0.07);
    expect(getSalesTaxRate('OR')).toBe(0);
    const e = calculateEstimate(form({}), getSalesTaxRate('OR'));
    expectMoney(e.salesTax, 0);
    expectMoney(e.totalPrice, 1953.6);
  });

  test('markup off removes the 20% professional markup only', () => {
    const e = calculateEstimate(form({ applyMarkup: false }), NC_TAX);
    expectMoney(e.markup, 0);
    expectMoney(e.totalPrice, 1628 * 1.07);
  });
});

test.describe('Pressure washing calculator (src/lib/estimator.ts)', () => {
  const pw = (overrides: Partial<FormData>) =>
    form({
      projectType: 'other',
      cleaningType: 'pressure_washing',
      squareFootage: 0,
      numberOfCleaners: 2,
      numberOfNights: 0,
      needsPressureWashing: true,
      ...overrides,
    });

  test('soft wash 2,000 sq ft + 1 chimney, 20 mi', () => {
    const e = calculateEstimate(
      pw({ pressureWashingArea: 2000, needsChimneyWash: true, chimneyCount: 1 }),
      NC_TAX
    );
    const t = totals(2000 * 0.18 + 95 + 100 + 99 + 99 + 150);
    expectMoney(e.basePrice, 0);
    expectMoney(e.pressureWashingCost, 360);
    expectMoney(e.chimneyWashCost, 95);
    expect(e.mobilizationFee).toBe(150);
    expectMoney(e.totalPrice, t.totalPrice);
    expectMoney(e.totalPrice, 1159.452);
  });

  test('soft wash minimum charge is $235', () => {
    const e = calculateEstimate(pw({ pressureWashingArea: 1000 }), NC_TAX);
    expectMoney(e.pressureWashingCost, 235);
  });

  test('roof, driveway, deck, and daily-rate pricing', () => {
    expectMoney(calculateEstimate(pw({ pressureWashingArea: 1500, pressureWashingType: 'roof_wash' }), NC_TAX).pressureWashingCost, 750);
    expectMoney(calculateEstimate(pw({ pressureWashingArea: 1000, pressureWashingType: 'driveway' }), NC_TAX).pressureWashingCost, 200);
    expectMoney(calculateEstimate(pw({ pressureWashingArea: 300, pressureWashingType: 'deck' }), NC_TAX).pressureWashingCost, 300);
    expectMoney(calculateEstimate(pw({ pressureWashingArea: 1, pressureWashingType: 'daily_rate' }), NC_TAX).pressureWashingCost, 1800);
  });
});

test.describe('Shared fee rules (src/lib/constants.ts)', () => {
  test('hourly travel buckets', () => {
    expect(calculateHourlyTravelFee(0)).toBe(100);
    expect(calculateHourlyTravelFee(40)).toBe(100); // local radius, 0.67 h
    expect(calculateHourlyTravelFee(60)).toBe(200);
    expect(calculateHourlyTravelFee(200)).toBe(700); // full round trip 400 mi = 6.67 h -> 7 buckets
  });

  test('mobilization by size and complexity', () => {
    expect(calculateMobilizationFee(2500, 'office')).toBe(150);
    expect(calculateMobilizationFee(2501, 'office')).toBe(250);
    expect(calculateMobilizationFee(10001, 'office')).toBe(400);
    expect(calculateMobilizationFee(1000, 'medical')).toBe(500);
    expect(calculateMobilizationFee(1000, 'luxury_garage')).toBe(500);
  });
});

test.describe('Quote screen additional adjustment (src/lib/utils.ts)', () => {
  // Rule: the adjustment scales the whole pre-tax subtotal (labor, fees, and markup).

  test('0% leaves the estimator subtotal unchanged', () => {
    const e = calculateEstimate(form({}), NC_TAX);
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, 0), 1953.6);
    expect(isQuoteBelowCost(e, 0)).toBe(false);
  });

  test('+10% raises the whole subtotal and keeps the built-in 20% markup', () => {
    const e = calculateEstimate(form({}), NC_TAX);
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, 10), 1953.6 * 1.1); // 2,148.96
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, 10), 2148.96);
    expect(getAdjustedQuotePreTaxSubtotal(e, 1)).toBeGreaterThan(getAdjustedQuotePreTaxSubtotal(e, 0));
  });

  test('-10% discounts the whole subtotal', () => {
    const e = calculateEstimate(form({}), NC_TAX);
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, -10), 1758.24);
  });

  test('project and cleaning multipliers are not applied twice', () => {
    const e = calculateEstimate(
      form({
        projectType: 'restaurant',
        cleaningType: 'rough_final',
        squareFootage: 3500,
        hasVCT: true,
        vctSquareFootage: 2000,
        distanceFromOffice: 60,
        urgencyLevel: 5,
        needsWindowCleaning: true,
        numberOfWindows: 10,
        numberOfLargeWindows: 4,
        numberOfHighAccessWindows: 2,
      }),
      NC_TAX
    );
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, 10), (8307.510816 / 1.07) * 1.1);
  });

  test('with markup off, the adjustment applies to the unmarked subtotal', () => {
    const e = calculateEstimate(form({ applyMarkup: false }), NC_TAX);
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, 10), 1628 * 1.1);
    expect(isQuoteBelowCost(e, -1)).toBe(true);
  });

  test('below-cost flag trips past the 20% markup (about -16.7%)', () => {
    const e = calculateEstimate(form({}), NC_TAX); // cost $1,628, quoted $1,953.60
    expect(isQuoteBelowCost(e, -16)).toBe(false);
    expect(isQuoteBelowCost(e, -17)).toBe(true);
  });

  test('out-of-range and invalid adjustments are clamped to -50%..+100%', () => {
    const e = calculateEstimate(form({}), NC_TAX);
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, 500), 1953.6 * 2);
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, -90), 1953.6 * 0.5);
    expectMoney(getAdjustedQuotePreTaxSubtotal(e, NaN), 1953.6);
  });
});

const cents = (amount: number) => Math.round(amount * 100);
const printedCents = (amount: number) => Math.round(Number(formatCurrency(amount).replace(/[$,]/g, '')) * 100);
const isWholeCents = (amount: number) => Math.abs(amount * 100 - Math.round(amount * 100)) < 1e-6;

test.describe('Cent-accurate totals (src/lib/utils.ts)', () => {
  test('roundToCents rounds half up and survives float noise', () => {
    expect(roundToCents(1.005)).toBe(1.01);
    expect(roundToCents(2.675)).toBe(2.68);
    expect(roundToCents(79.3163)).toBe(79.32);
    expect(roundToCents(1133.085)).toBe(1133.09);
    expect(roundToCents(0)).toBe(0);
  });

  test('final cleaning: printed subtotal + tax always equals the printed total, -50%..+100%', () => {
    let legacyMismatches = 0;
    let checked = 0;
    const failures: string[] = [];
    for (let sqft = 800; sqft <= 30000; sqft += 997) {
      for (const overrides of [{}, { applyMarkup: false }, { hasVCT: true, vctSquareFootage: Math.floor(sqft / 3) }]) {
        const f = form({ squareFootage: sqft, ...overrides });
        const e = calculateEstimate(f, NC_TAX);
        for (let adj = -50; adj <= 100; adj++) {
          const raw = getAdjustedQuotePreTaxSubtotal(e, adj);
          const a = getQuoteDocumentAmounts(f, e, raw);
          const ok =
            isWholeCents(a.subtotal) &&
            isWholeCents(a.salesTax) &&
            isWholeCents(a.finalTotal) &&
            cents(a.subtotal) + cents(a.salesTax) === cents(a.finalTotal) &&
            printedCents(a.subtotal) + printedCents(a.salesTax) === printedCents(a.finalTotal) &&
            cents(a.salesTax) === Math.round(cents(a.subtotal) * NC_TAX);
          if (!ok) failures.push(`${sqft} sq ft ${JSON.stringify(overrides)} ${adj}%: ${JSON.stringify(a)}`);
          if (printedCents(raw) + printedCents(raw * NC_TAX) !== printedCents(raw * (1 + NC_TAX))) legacyMismatches++;
          checked++;
        }
      }
    }
    expect(failures).toEqual([]);
    expect(checked).toBeGreaterThan(10000);
    // The old unrounded math printed parts that did not add up to the total in some of these cases.
    expect(legacyMismatches).toBeGreaterThan(0);
  });

  test('estimate screen: cost + markup + tax adds up to the total, matching the quote at 0%', () => {
    for (let sqft = 800; sqft <= 30000; sqft += 1499) {
      const f = form({ squareFootage: sqft, distanceFromOffice: 55, hasVCT: true, vctSquareFootage: 333 });
      const e = calculateEstimate(f, NC_TAX);
      const d = getEstimateDisplayTotals(f, e);
      const q = getQuoteDocumentAmounts(f, e);
      expect(cents(d.subtotal) + cents(d.markup)).toBe(cents(q.subtotal));
      expect(cents(d.subtotal) + cents(d.markup) + cents(d.salesTax)).toBe(cents(d.total));
      expect(d.total).toBe(q.finalTotal);
      expect(Math.abs(d.total - e.totalPrice)).toBeLessThan(0.011);
    }
  });

  test('window share and primary service split stay in whole cents and add up', () => {
    const f = form({ needsWindowCleaning: true, numberOfWindows: 37, numberOfLargeWindows: 5, numberOfHighAccessWindows: 3 });
    const e = calculateEstimate(f, NC_TAX);
    const a = getQuoteDocumentAmounts(f, e, getAdjustedQuotePreTaxSubtotal(e, 7));
    expect(a.windowQuoteShare).toBeGreaterThan(0);
    expect(isWholeCents(a.windowQuoteShare) && isWholeCents(a.subtotalForPrimaryService)).toBe(true);
    expect(cents(a.windowQuoteShare) + cents(a.subtotalForPrimaryService)).toBe(cents(a.subtotal));
  });

  test('pressure washing keeps its existing unrounded document math', () => {
    const f = form({
      projectType: 'other',
      cleaningType: 'pressure_washing',
      squareFootage: 0,
      numberOfCleaners: 2,
      numberOfNights: 0,
      needsPressureWashing: true,
      pressureWashingArea: 2000,
    });
    const e = calculateEstimate(f, NC_TAX);
    const raw = getAdjustedQuotePreTaxSubtotal(e, 3.3);
    const a = getQuoteDocumentAmounts(f, e, raw);
    expect(a.subtotal).toBe(raw);
    expect(a.salesTax).toBe(raw * NC_TAX);
    expect(a.finalTotal).toBe(raw + raw * NC_TAX);
    const d = getEstimateDisplayTotals(f, e);
    expect(d).toEqual({ subtotal: e.totalBeforeMarkup, markup: e.markup, salesTax: e.salesTax, total: e.totalPrice });
    expect(formatCurrency(getQuoteDocumentAmounts(f, e).finalTotal)).toBe('$1,037.47');
  });
});

test.describe('Building shell pricing (src/lib/estimator.ts)', () => {
  test('final clean uses the fixed $850 base, not square footage or the $0.12 shell rate', () => {
    const small = calculateEstimate(form({
      projectType: 'building_shell',
      cleaningType: 'final',
      squareFootage: 500,
      hasVCT: true,
      vctSquareFootage: 3000,
      distanceFromOffice: 20,
    }), NC_TAX);
    const large = calculateEstimate(form({
      projectType: 'building_shell',
      cleaningType: 'final',
      squareFootage: 20000,
      distanceFromOffice: 20,
    }), NC_TAX);

    const base = 850 * 1.1 * 1.2; // fixed shell fee x building-shell project x final
    const travel = 100;
    const fees = 99 + 99 + 500; // scheduling + invoicing + complex mobilization
    const t = totals(base + travel + fees);

    expectMoney(base, 1122);
    expectMoney(small.basePrice, base);
    expectMoney(large.basePrice, base);
    expect(small.vctCost).toBe(0);
    expect(small.mobilizationFee).toBe(500);
    expect(large.mobilizationFee).toBe(500);
    expectMoney(small.travelCost, travel);
    expectMoney(small.totalBeforeMarkup, t.totalBeforeMarkup);
    expectMoney(small.markup, t.markup);
    expectMoney(small.salesTax, t.salesTax);
    expectMoney(small.totalPrice, 2465.28);
    expectMoney(small.totalPrice, t.totalPrice);
    expect(small.estimatedHours).toBe(12); // 10 base hours x 1.2 final time multiplier
    expect(small.timeToCompleteInDays).toBe(2);
  });

  test('rough clean uses the 0.8 price multiplier and the 0.7 time multiplier', () => {
    const e = calculateEstimate(form({
      projectType: 'building_shell',
      cleaningType: 'rough',
      squareFootage: 8000,
      distanceFromOffice: 20,
    }), NC_TAX);
    const base = 850 * 1.1 * 0.8;
    const t = totals(base + 100 + 99 + 99 + 500);

    expectMoney(base, 748);
    expectMoney(e.basePrice, base);
    expectMoney(e.totalPrice, t.totalPrice);
    expect(e.estimatedHours).toBe(7); // 10 x 0.7 rough time multiplier
  });

  test('requested windows are added at the full rate and an exterior-only selection does not halve them', () => {
    const e = calculateEstimate(form({
      projectType: 'building_shell',
      cleaningType: 'final',
      squareFootage: 500,
      distanceFromOffice: 20,
      needsWindowCleaning: true,
      numberOfWindows: 10,
      windowServiceSides: 'exterior',
      windowCondition: 'poor',
    }), NC_TAX);
    const windows = 10 * 18;
    const t = totals(1122 + 100 + windows + 99 + 99 + 500);

    expectMoney(windows, 180);
    expectMoney(e.windowCleaningCost, windows);
    expectMoney(e.totalBeforeMarkup, t.totalBeforeMarkup);
    expectMoney(e.totalPrice, t.totalPrice);
  });
});

test.describe('Assisted living pricing (src/lib/estimator.ts)', () => {
  test('final clean prices bed/bath units plus the facility fee, not square footage', () => {
    const e = calculateEstimate(form({
      projectType: 'assisted_living',
      cleaningType: 'final',
      squareFootage: 12000,
      numberOfBedBaths: 8,
      distanceFromOffice: 20,
    }), NC_TAX);
    const base = (8 * 150 + 500) * 1.5 * 1.2;
    const t = totals(base + 100 + 99 + 99 + 500);

    expectMoney(base, 3060);
    expectMoney(e.basePrice, base);
    expect(e.vctCost).toBe(0);
    expect(e.mobilizationFee).toBe(500);
    expectMoney(e.totalBeforeMarkup, t.totalBeforeMarkup);
    expectMoney(e.markup, t.markup);
    expectMoney(e.salesTax, t.salesTax);
    expectMoney(e.totalPrice, 4953.672);
    expectMoney(e.totalPrice, t.totalPrice);
    expect(e.estimatedHours).toBeCloseTo(33.6, 6); // (8 x 2.5 + 8 facility hours) x 1.2
    expect(e.timeToCompleteInDays).toBe(5);
  });

  test('window counts are priced at the full rate even when window cleaning is not checked', () => {
    const e = calculateEstimate(form({
      projectType: 'assisted_living',
      cleaningType: 'final',
      numberOfBedBaths: 8,
      distanceFromOffice: 20,
      needsWindowCleaning: false,
      numberOfWindows: 4,
      windowServiceSides: 'interior',
      windowCondition: 'poor',
    }), NC_TAX);
    const windows = 4 * 18;
    const t = totals(3060 + 100 + windows + 99 + 99 + 500);

    expectMoney(e.windowCleaningCost, 72);
    expectMoney(e.totalBeforeMarkup, t.totalBeforeMarkup);
    expectMoney(e.totalPrice, t.totalPrice);
  });
});

test.describe('Overnight pricing (src/lib/estimator.ts)', () => {
  test('a day job keeps overnight cost at zero for a large crew and several nights', () => {
    const day = calculateEstimate(form({
      stayingOvernight: false,
      numberOfCleaners: 7,
      numberOfNights: 3,
      distanceFromOffice: 60,
      urgencyLevel: 5,
    }), NC_TAX);
    const base = 5000 * 0.18 * 1.2;
    const travel = 200;
    const labor = (base + travel) * 1.16;
    const t = totals(labor + 99 + 99 + 250);

    expect(day.overnightCost).toBe(0);
    expectMoney(day.totalBeforeMarkup, t.totalBeforeMarkup);
    expectMoney(day.totalPrice, t.totalPrice);
  });

  test('two people use one room and no extra vehicle', () => {
    const e = calculateEstimate(form({
      stayingOvernight: true,
      numberOfCleaners: 2,
      numberOfNights: 2,
      distanceFromOffice: 20,
    }), NC_TAX);
    const hotel = 1 * 180 * 2;
    const perDiem = 2 * 90 * 2;
    const overnight = (hotel + perDiem) * 1.05;
    const t = totals(5000 * 0.18 * 1.2 + 100 + overnight + 99 + 99 + 250);

    expect(hotel).toBe(360);
    expect(perDiem).toBe(360);
    expect(overnight).toBe(756);
    expectMoney(e.overnightCost, overnight);
    expectMoney(e.totalBeforeMarkup, t.totalBeforeMarkup);
  });

  test('three people still share the travel already charged and add no extra vehicle', () => {
    const e = calculateEstimate(form({
      stayingOvernight: true,
      numberOfCleaners: 3,
      numberOfNights: 1,
      distanceFromOffice: 20,
    }), NC_TAX);
    const hotel = 2 * 180;
    const perDiem = 3 * 90;
    const overnight = (hotel + perDiem) * 1.05;

    expect(hotel).toBe(360);
    expect(perDiem).toBe(270);
    expect(overnight).toBe(661.5);
    expectMoney(e.overnightCost, overnight);
  });

  test('four people add one extra vehicle at the same hourly travel fee, then 5% coordination', () => {
    const e = calculateEstimate(form({
      stayingOvernight: true,
      numberOfCleaners: 4,
      numberOfNights: 2,
      distanceFromOffice: 20,
      urgencyLevel: 5,
    }), NC_TAX);
    const hotel = 2 * 180 * 2;
    const perDiem = 4 * 90 * 2;
    const extraVehicle = 1 * 100;
    const overnight = (hotel + perDiem + extraVehicle) * 1.05;
    const labor = (5000 * 0.18 * 1.2 + 100 + overnight) * 1.16;
    const t = totals(labor + 99 + 99 + 250);

    expect(hotel).toBe(720);
    expect(perDiem).toBe(720);
    expect(extraVehicle).toBe(100);
    expect(overnight).toBe(1617);
    expectMoney(e.overnightCost, overnight);
    expectMoney(e.totalBeforeMarkup, t.totalBeforeMarkup);
    expectMoney(e.totalPrice, t.totalPrice);
  });

  test('seven people on a 60-mile job add two extra vehicles at the $200 travel fee', () => {
    const e = calculateEstimate(form({
      stayingOvernight: true,
      numberOfCleaners: 7,
      numberOfNights: 1,
      distanceFromOffice: 60,
    }), NC_TAX);
    const hotel = 4 * 180;
    const perDiem = 7 * 90;
    const extraVehicles = 2 * calculateHourlyTravelFee(60);
    const overnight = (hotel + perDiem + extraVehicles) * 1.05;

    expect(calculateHourlyTravelFee(60)).toBe(200);
    expect(hotel).toBe(720);
    expect(perDiem).toBe(630);
    expect(extraVehicles).toBe(400);
    expect(overnight).toBe(1837.5);
    expectMoney(e.overnightCost, overnight);
  });
});

test.describe('Project address formatting (src/lib/utils.ts)', () => {
  test('joins street, city, state and ZIP and skips blanks', () => {
    expect(formatProjectAddress(form({ projectStreet: ' 12 Main St ', projectCity: 'High Point', projectState: 'NC', projectZip: '27265' })))
      .toBe('12 Main St, High Point, NC 27265');
    expect(formatProjectAddress(form({ projectCity: 'Greensboro', projectState: 'NC' }))).toBe('Greensboro, NC');
    expect(formatProjectAddress(form({ projectStreet: '5 Elm Rd' }))).toBe('5 Elm Rd');
    expect(formatProjectAddress(form({}))).toBe('');
  });
});
