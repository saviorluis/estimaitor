import { test, expect, type Page } from '@playwright/test';
import type { ManualProspect } from '../../src/lib/prospects/types';

const PROSPECTS_KEY = 'estimaitor_pi_prospects_v1';

function record(overrides: Partial<ManualProspect> & { id: string }): ManualProspect {
  return {
    kind: 'manual',
    dataOrigin: 'manual',
    propertyType: 'commercial',
    address: { line1: '120 N Elm St', city: 'Greensboro', state: 'NC', zip: '27401' },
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
const stored = (page: Page) =>
  page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || 'null'), PROSPECTS_KEY) as Promise<{
    version: number;
    prospects: ManualProspect[];
  } | null>;

async function seed(page: Page, prospect: ManualProspect) {
  await page.goto('/prospects');
  await page.evaluate(
    ([key, value]) => window.localStorage.setItem(key, value),
    [PROSPECTS_KEY, JSON.stringify({ version: 1, prospects: [prospect] })]
  );
  await page.goto(`/prospects?id=${prospect.id}`);
  await expect(page.getByTestId('prospects-loading')).toHaveCount(0);
  await expect(detail(page).getByRole('heading', { level: 2 })).toBeVisible();
}

async function openEdit(page: Page) {
  await detail(page).getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByRole('heading', { name: 'Edit prospect' })).toBeVisible();
  const details = page.getByRole('button', { name: /^More details/ });
  if ((await details.getAttribute('aria-expanded')) !== 'true') await details.click();
}

test.describe('Prospect measurement verification workflow', () => {
  test('enter preliminary, edit preliminary, mark verified, replace twice, and unverify', async ({ page }) => {
    await seed(page, record({ id: 'mp-measure-1' }));
    await openEdit(page);

    await page.locator('#pf-squareFootage').fill('7500');
    await page.locator('#pf-squareFootageSource').selectOption('listing');
    await page.locator('#pf-squareFootageNote').fill('from flyer');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(detail(page)).toBeVisible();
    let saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootageMeasure?.preliminary).toMatchObject({ value: 7500, source: 'listing', note: 'from flyer' });
    expect(saved.squareFootageMeasure?.verified).toBeUndefined();
    expect(saved.squareFootage).toBe(7500);

    await openEdit(page);
    await page.locator('#pf-squareFootage').fill('7600');
    await page.getByRole('button', { name: 'Save changes' }).click();
    saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootageMeasure?.preliminary?.value).toBe(7600);
    expect(saved.squareFootageMeasure?.verified).toBeUndefined();
    expect(saved.squareFootage).toBe(7600);

    await openEdit(page);
    await page.getByTestId('mark-verified-squareFootage').click();
    await expect(page.getByTestId('measure-squareFootage-verified')).toContainText('7600');
    await page.getByRole('button', { name: 'Save changes' }).click();
    saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootageMeasure?.preliminary?.value).toBe(7600);
    expect(saved.squareFootageMeasure?.verified?.value).toBe(7600);
    expect(saved.squareFootageMeasure?.verifiedHistory).toBeUndefined();

    await openEdit(page);
    await page.locator('#pf-squareFootage').fill('7400');
    await page.getByRole('button', { name: 'Save changes' }).click();
    saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootageMeasure?.preliminary?.value).toBe(7400);
    expect(saved.squareFootageMeasure?.verified?.value).toBe(7600);
    expect(saved.squareFootage).toBe(7600);

    await openEdit(page);
    await page.getByTestId('replace-verified-squareFootage').click();
    await page.locator('#pf-squareFootage-replace-value').fill('8000');
    await page.locator('#pf-squareFootage-replace-source').selectOption('site_visit');
    await page.getByLabel('Replacement note').fill('laser on site');
    await page.getByTestId('confirm-replace-squareFootage').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootageMeasure?.verified?.value).toBe(8000);
    expect(saved.squareFootageMeasure?.preliminary?.value).toBe(7400);
    expect(saved.squareFootage).toBe(8000);
    expect(saved.squareFootageMeasure?.verifiedHistory).toHaveLength(1);
    expect(saved.squareFootageMeasure?.verifiedHistory?.[0]).toMatchObject({ value: 7600, reason: 'replaced' });

    await openEdit(page);
    await page.getByTestId('replace-verified-squareFootage').click();
    await page.locator('#pf-squareFootage-replace-value').fill('8200');
    await page.locator('#pf-squareFootage-replace-source').selectOption('trusted_document');
    await page.getByTestId('confirm-replace-squareFootage').click();
    await expect(page.getByTestId('verified-history-squareFootage')).toContainText('7600');
    await expect(page.getByTestId('verified-history-squareFootage')).toContainText('8000');
    await page.getByRole('button', { name: 'Save changes' }).click();
    saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootageMeasure?.verifiedHistory).toHaveLength(2);
    expect(saved.squareFootageMeasure?.verifiedHistory?.map((entry) => entry.value)).toEqual([7600, 8000]);
    expect(saved.squareFootageMeasure?.verified?.value).toBe(8200);
    await expect(detail(page)).toContainText('Previous verified 7,600');
    await expect(detail(page)).toContainText('Previous verified 8,000');

    await openEdit(page);
    await page.getByTestId('unverify-squareFootage').click();
    await page.getByRole('button', { name: 'Save changes' }).click();
    saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootageMeasure?.verified).toBeUndefined();
    expect(saved.squareFootageMeasure?.preliminary?.value).toBe(7400);
    expect(saved.squareFootage).toBe(7400);
    expect(saved.squareFootageMeasure?.verifiedHistory).toHaveLength(3);
    expect(saved.squareFootageMeasure?.verifiedHistory?.[2]).toMatchObject({ value: 8200, reason: 'unverified' });
  });

  test('collecting office distance writes distanceFromOffice and Window Stage A can become ready', async ({ page }) => {
    await seed(
      page,
      record({
        id: 'mp-window-distance',
        cleaningOpportunities: { primary: 'window_cleaning' },
        standardWindows: 18,
        largeWindows: 2,
        highAccessWindows: 0,
        windowServiceSides: 'interior_exterior',
      })
    );
    await expect(detail(page).getByTestId('estimate-price-preview')).toHaveAttribute('data-preview-status', 'incomplete');

    await openEdit(page);
    await page.locator('#pf-distanceFromOffice').fill('15');
    await page.getByRole('button', { name: 'Save changes' }).click();
    const saved = (await stored(page))!.prospects[0];
    expect(saved.distanceFromOffice).toBe(15);
    expect(saved.officeDistanceMeasure?.preliminary?.value).toBe(15);
    expect(saved.officeDistanceMeasure?.verified).toBeUndefined();
    await expect(detail(page).getByTestId('estimate-price-preview')).toHaveAttribute('data-preview-status', 'ready');
  });

  test('verified square footage is shown as verified on detail without opening More details', async ({ page }) => {
    await seed(
      page,
      record({
        id: 'mp-verified-sqft',
        squareFootage: 8000,
        squareFootageMeasure: {
          preliminary: { value: 7500, source: 'listing' },
          verified: { value: 8000, source: 'site_visit', verifiedAt: '2026-10-16', note: 'laser' },
        },
      })
    );
    await expect(page.getByRole('button', { name: /^More details/ })).toHaveCount(0);
    const primary = detail(page).getByTestId('square-footage-primary');
    await expect(primary).toHaveAttribute('data-status', 'Verified');
    await expect(detail(page).getByTestId('square-footage-status')).toHaveText('Verified');
    await expect(primary).toContainText('8,000 sq ft');
    await expect(primary).not.toContainText('Entered manually · not verified');
    await expect(detail(page).getByTestId('square-footage-preliminary')).toContainText('Preliminary 7,500 sq ft');
    await expect(detail(page).getByTestId('square-footage-verified')).toContainText('Verified 8,000 sq ft');
  });

  test('legacy out-of-range square footage survives an unrelated notes edit', async ({ page }) => {
    await seed(page, record({ id: 'mp-legacy-sqft', squareFootage: 50, internalNotes: 'Original notes' }));
    await expect(detail(page).getByTestId('square-footage-status')).toHaveText('Not eligible for pricing');
    await detail(page).getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('heading', { name: 'Edit prospect' })).toBeVisible();
    const details = page.getByRole('button', { name: /^More details/ });
    if ((await details.getAttribute('aria-expanded')) !== 'true') await details.click();
    await page.locator('#pf-internalNotes').fill('Updated notes only');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(detail(page)).toBeVisible();
    const saved = (await stored(page))!.prospects[0];
    expect(saved.squareFootage).toBe(50);
    expect(saved.internalNotes).toBe('Updated notes only');
    await expect(detail(page).getByTestId('square-footage-primary')).toContainText('50 sq ft');
  });
});
