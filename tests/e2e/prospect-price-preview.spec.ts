import { test, expect, type Page } from '@playwright/test';
import type { ManualProspect } from '../../src/lib/prospects/types';
import {
  DEMO_NOT_PRICED_LABEL,
  NEEDS_MEASUREMENTS_LABEL,
  PRICE_ESTIMATES_EMPTY_STATE,
  prospectPricePreview,
} from '../../src/lib/prospects/pricePreview';
import { TONE_MARKER } from '../../src/components/prospects/styles';

const PROSPECTS_KEY = 'estimaitor_pi_prospects_v1';

function record(overrides: Partial<ManualProspect> & { id: string }): ManualProspect {
  return {
    kind: 'manual',
    dataOrigin: 'manual',
    propertyType: 'commercial',
    address: { line1: '120 N Elm St', city: 'Greensboro', state: 'NC', zip: '27401' },
    coordinates: { lat: 36.0726, lng: -79.792 },
    source: { type: 'drive_by', note: 'Site walk' },
    researchedAt: '2026-10-01',
    status: 'ready_to_quote',
    referenceUrls: [],
    name: 'Elm Street Lofts',
    createdAt: '2026-10-01T12:00:00.000Z',
    updatedAt: '2026-10-01T12:00:00.000Z',
    ...overrides,
  };
}

const detail = (page: Page) => page.getByTestId('prospect-detail');
const priceToggle = (page: Page) => page.getByTestId('show-price-estimates');

async function seed(page: Page, records: ManualProspect[], id: string) {
  await page.goto('/prospects');
  await page.evaluate(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
      window.localStorage.removeItem('estimaitor_form_data');
      window.localStorage.removeItem('estimaitor_estimate_data');
      window.localStorage.removeItem('estimaitor_pi_estimate_handoff_v1');
    },
    [PROSPECTS_KEY, JSON.stringify({ version: 1, prospects: records })] as const
  );
  await page.goto(`/prospects?id=${id}&view=map`);
  await expect(page.getByTestId('prospects-loading')).toHaveCount(0);
  await expect(detail(page).getByRole('heading', { level: 2 })).toBeVisible();
}

test.describe('Prospect calculator price preview (Stage A)', () => {
  test('detail shows live calculator amount; map prices stay off until toggled', async ({ page }) => {
    const ready = record({
      id: 'mp-ready-window',
      cleaningOpportunities: { primary: 'window_cleaning' },
      standardWindows: 18,
      largeWindows: 2,
      highAccessWindows: 0,
      windowServiceSides: 'interior_exterior',
      distanceFromOffice: 15,
      preliminaryPrice: { low: 100, high: 200 },
    });
    const expected = prospectPricePreview(ready);
    expect(expected.status).toBe('ready');
    expect(expected.amount).toBeGreaterThan(0);

    await seed(page, [ready], 'mp-ready-window');

    // Detail always calculates from the live calculator (not the research band).
    const preview = detail(page).getByTestId('estimate-price-preview');
    await expect(preview).toHaveAttribute('data-preview-status', 'ready');
    const amountText = await detail(page).getByTestId('estimate-preview-amount').innerText();
    const shown = Number(amountText.replace(/[^0-9.]/g, ''));
    expect(shown).toBe(Math.round(expected.amount!));
    await expect(detail(page).getByTestId('preliminary-price')).toContainText('$100');
    await expect(detail(page).getByTestId('preliminary-price')).toContainText('$200');

    const marker = page.locator('[data-marker-id="mp-ready-window"]');
    await expect(marker).toHaveAttribute('data-price-preview', 'ready');
    await expect(marker).toHaveAttribute('data-price-amount', String(Math.round(expected.amount!)));

    // Toggle defaults OFF: no price chip / empty state; pin keeps commercial tone color.
    await expect(priceToggle(page)).not.toBeChecked();
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(0);
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveCount(0);
    await expect(page.getByTestId('marker-needs-measurements')).toHaveCount(0);
    await expect(marker).toHaveAttribute('data-price-visible', 'false');
    await expect(marker).toHaveCSS('background-color', 'rgb(79, 70, 229)'); // TONE_MARKER.commercial.fill #4f46e5
    expect(TONE_MARKER.commercial.fill).toBe('#4f46e5');

    // Toggle ON: ready price label appears; empty state stays hidden; fill stays service-type color.
    await priceToggle(page).check();
    await expect(priceToggle(page)).toBeChecked();
    await expect(marker).toHaveAttribute('data-price-visible', 'true');
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(1);
    await expect(page.getByTestId('marker-price-chip')).toContainText(
      Math.round(expected.amount!).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 })
    );
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveCount(0);
    await expect(page.getByTestId('marker-needs-measurements')).toHaveCount(0);
    await expect(marker).toHaveCSS('background-color', 'rgb(79, 70, 229)');

    // Toggle OFF again hides chips / empty state without changing tone color.
    await priceToggle(page).uncheck();
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(0);
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveCount(0);
    await expect(marker).toHaveAttribute('data-price-visible', 'false');
    await expect(marker).toHaveCSS('background-color', 'rgb(79, 70, 229)');
  });

  test('incomplete prospects show Needs measurements (never a dollar) when prices are on', async ({ page }) => {
    const incomplete = record({
      id: 'mp-incomplete-window',
      cleaningOpportunities: { primary: 'window_cleaning' },
      windowCount: 40,
      countConfidence: 'low',
    });
    await seed(page, [incomplete], 'mp-incomplete-window');

    await expect(detail(page).getByTestId('estimate-price-preview')).toHaveAttribute('data-preview-status', 'incomplete');
    await expect(detail(page).getByTestId('estimate-preview-missing')).toContainText(/window-count split/i);
    await expect(detail(page).getByTestId('estimate-preview-amount')).toHaveCount(0);

    const marker = page.locator('[data-marker-id="mp-incomplete-window"]');
    await expect(marker).toHaveAttribute('data-price-preview', 'incomplete');
    await expect(marker).not.toHaveAttribute('data-price-amount');
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(0);
    await expect(page.getByTestId('marker-needs-measurements')).toHaveCount(0);
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveCount(0);

    await priceToggle(page).check();
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(0);
    await expect(marker).toHaveAttribute('data-price-visible', 'false');
    await expect(page.getByTestId('marker-needs-measurements')).toHaveCount(1);
    await expect(page.getByTestId('marker-needs-measurements')).toHaveText(NEEDS_MEASUREMENTS_LABEL);
    await expect(page.getByTestId('marker-needs-measurements')).toHaveAttribute('title', /window-count split/i);
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveText(PRICE_ESTIMATES_EMPTY_STATE);
    await expect(marker).toHaveCSS('background-color', 'rgb(79, 70, 229)');

    await priceToggle(page).uncheck();
    await expect(page.getByTestId('marker-needs-measurements')).toHaveCount(0);
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveCount(0);
  });

  test('toggle ON with zero ready estimates shows empty state; sample pins stay not priced', async ({ page }) => {
    await page.goto('/prospects?view=map');
    await expect(page.getByTestId('prospects-loading')).toHaveCount(0);
    await expect(page.getByTestId('sample-map')).toBeVisible();

    const sampleMarker = page.locator('[data-origin="sample"]').first();
    await expect(sampleMarker).toBeVisible();
    await expect(priceToggle(page)).not.toBeChecked();
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveCount(0);
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(0);
    await expect(page.getByTestId('marker-demo-not-priced')).toHaveCount(0);

    await priceToggle(page).check();
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveText(PRICE_ESTIMATES_EMPTY_STATE);
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(0);
    await expect(page.getByTestId('marker-demo-not-priced').first()).toHaveText(DEMO_NOT_PRICED_LABEL);
    await expect(page.getByText(/Sample demo pins are never priced/i)).toBeVisible();

    // Sample pin fill stays property-type colored (not a price color).
    await expect(sampleMarker).toHaveAttribute('data-price-visible', 'false');
    await expect(sampleMarker).toHaveAttribute('data-price-preview', 'none');

    await priceToggle(page).uncheck();
    await expect(page.getByTestId('price-estimates-empty-state')).toHaveCount(0);
    await expect(page.getByTestId('marker-demo-not-priced')).toHaveCount(0);
  });

  test('final cleaning primary stays unavailable for Stage A preview', async ({ page }) => {
    await seed(
      page,
      [
        record({
          id: 'mp-final',
          cleaningOpportunities: { primary: 'final_cleaning' },
          squareFootage: 8000,
          distanceFromOffice: 12,
        }),
      ],
      'mp-final'
    );
    await expect(detail(page).getByTestId('estimate-price-preview')).toHaveAttribute(
      'data-preview-status',
      'unavailable'
    );
    await expect(detail(page).getByTestId('estimate-price-preview')).toContainText(/not available yet/i);
    await expect(detail(page).getByTestId('estimate-preview-amount')).toHaveCount(0);

    await priceToggle(page).check();
    await expect(page.getByTestId('marker-price-chip')).toHaveCount(0);
    await expect(page.locator('[data-marker-id="mp-final"]')).toHaveAttribute('data-price-visible', 'false');
  });

  test('Make Quote still opens from a ready preview prospect', async ({ page }) => {
    await seed(
      page,
      [
        record({
          id: 'mp-quote',
          cleaningOpportunities: { primary: 'window_cleaning' },
          standardWindows: 10,
          largeWindows: 0,
          highAccessWindows: 0,
          windowServiceSides: 'exterior',
          distanceFromOffice: 8,
        }),
      ],
      'mp-quote'
    );
    await expect(detail(page).getByTestId('estimate-price-preview')).toHaveAttribute('data-preview-status', 'ready');
    await detail(page).getByRole('button', { name: 'Make Quote' }).click();
    await expect(page.getByTestId('cleaning-opportunity-picker')).toBeVisible();
    await page.getByTestId('confirm-quote-destination').click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('prospect-draft-banner')).toContainText('Window cleaning');
  });
});
