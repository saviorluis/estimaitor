import { test, expect, type Page } from '@playwright/test';
import type { ManualProspect } from '../../src/lib/prospects/types';
import { prospectPricePreview } from '../../src/lib/prospects/pricePreview';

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
  test('ready window prospect shows calculator amount on detail and marker data', async ({ page }) => {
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

    const preview = detail(page).getByTestId('estimate-price-preview');
    await expect(preview).toHaveAttribute('data-preview-status', 'ready');
    const amountText = await detail(page).getByTestId('estimate-preview-amount').innerText();
    const shown = Number(amountText.replace(/[^0-9.]/g, ''));
    expect(shown).toBe(Math.round(expected.amount!));

    // Research band stays separate and is not the calculator figure.
    await expect(detail(page).getByTestId('preliminary-price')).toContainText('$100');
    await expect(detail(page).getByTestId('preliminary-price')).toContainText('$200');

    const marker = page.locator('[data-marker-id="mp-ready-window"]');
    await expect(marker).toHaveAttribute('data-price-preview', 'ready');
    await expect(marker).toHaveAttribute('data-price-amount', String(Math.round(expected.amount!)));
  });

  test('incomplete window prospect lists missing inputs and marks the pin incomplete', async ({ page }) => {
    const incomplete = record({
      id: 'mp-incomplete-window',
      cleaningOpportunities: { primary: 'window_cleaning' },
      windowCount: 40,
      countConfidence: 'low',
      // research total only — no explicit split / sides / distance
    });
    await seed(page, [incomplete], 'mp-incomplete-window');

    const preview = detail(page).getByTestId('estimate-price-preview');
    await expect(preview).toHaveAttribute('data-preview-status', 'incomplete');
    await expect(detail(page).getByTestId('estimate-preview-missing')).toContainText(/window-count split/i);
    await expect(detail(page).getByTestId('estimate-preview-amount')).toHaveCount(0);

    await expect(page.locator('[data-marker-id="mp-incomplete-window"]')).toHaveAttribute(
      'data-price-preview',
      'incomplete'
    );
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
