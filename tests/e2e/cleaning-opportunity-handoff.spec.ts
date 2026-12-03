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

async function seed(page: Page, records: ManualProspect[], id: string) {
  await page.goto('/prospects');
  await page.evaluate(
    ([key, value]) => {
      window.localStorage.setItem(key, value);
      window.localStorage.removeItem('estimaitor_form_data');
      window.localStorage.removeItem('estimaitor_estimate_data');
      window.localStorage.removeItem('estimaitor_contract_form_data');
      window.localStorage.removeItem('estimaitor_pi_estimate_handoff_v1');
    },
    [PROSPECTS_KEY, JSON.stringify({ version: 1, prospects: records })] as const
  );
  await page.goto(`/prospects?id=${id}`);
  await expect(page.getByTestId('prospects-loading')).toHaveCount(0);
  await expect(detail(page).getByRole('heading', { level: 2 })).toBeVisible();
}

async function confirmDestination(page: Page, destination: string) {
  await detail(page).getByRole('button', { name: 'Make Quote' }).click();
  await expect(page.getByTestId('cleaning-opportunity-picker')).toBeVisible();
  await page.getByTestId('quote-destination').selectOption(destination);
  await page.getByTestId('confirm-quote-destination').click();
}

test.describe('Cleaning Opportunity handoff', () => {
  test('unset opportunity asks, saves primary, and opens window draft', async ({ page }) => {
    await seed(page, [record({ id: 'mp-unset' })], 'mp-unset');
    await expect(detail(page).getByTestId('cleaning-opportunity')).toContainText('Not chosen yet');

    await confirmDestination(page, 'window_cleaning');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('prospect-draft-banner')).toContainText('Window cleaning');
    await expect(page.locator('#cleaningType')).toHaveValue('window_cleaning_only');

    await page.goto('/prospects?id=mp-unset');
    await expect(detail(page).getByTestId('cleaning-opportunity')).toContainText('Window cleaning');
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || 'null'), PROSPECTS_KEY);
    expect(stored.prospects[0].cleaningOpportunities).toEqual({ primary: 'window_cleaning' });
  });

  test('existing primary is not overwritten when quoting a different service', async ({ page }) => {
    await seed(
      page,
      [record({ id: 'mp-primary', cleaningOpportunities: { primary: 'window_cleaning' }, squareFootage: 8000 })],
      'mp-primary'
    );

    await confirmDestination(page, 'final_cleaning');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId('prospect-draft-banner')).toContainText('Final / post-construction');
    await expect(page.locator('#cleaningType')).toHaveValue('final');
    await expect(page.locator('#squareFootage')).toHaveValue('8000');

    await page.goto('/prospects?id=mp-primary');
    await expect(detail(page).getByTestId('cleaning-opportunity')).toContainText('Window cleaning');
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || 'null'), PROSPECTS_KEY);
    expect(stored.prospects[0].cleaningOpportunities.primary).toBe('window_cleaning');
  });

  test('VCT destination opens VCT cleaning type', async ({ page }) => {
    await seed(page, [record({ id: 'mp-vct', cleaningOpportunities: { primary: 'vct_only' } })], 'mp-vct');
    await confirmDestination(page, 'vct_only');
    await expect(page.locator('#cleaningType')).toHaveValue('vct_only');
    await expect(page.getByTestId('prospect-draft-banner')).toContainText('VCT only');
  });

  test('pressure washing destination opens pressure wash mode with identity only', async ({ page }) => {
    await seed(
      page,
      [
        record({
          id: 'mp-pw',
          cleaningOpportunities: { primary: 'pressure_washing' },
          contactName: 'Alex Client',
          distanceFromOffice: 22,
        }),
      ],
      'mp-pw'
    );
    await confirmDestination(page, 'pressure_washing');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /Pressure Washing Estimate/i })).toBeVisible();
    await expect(page.getByTestId('prospect-draft-banner')).toContainText('Elm Street Lofts');
    await expect(page.locator('input[name="clientName"]')).toHaveValue('Alex Client');
    await expect(page.locator('input[name="projectName"]')).toHaveValue('Elm Street Lofts');
    await expect(page.locator('#pressureWashingArea')).toHaveValue('');
    await expect(page.locator('#distanceFromOffice')).toHaveValue('22');
  });

  test('janitorial destination opens contract mode with facility identity', async ({ page }) => {
    await seed(
      page,
      [
        record({
          id: 'mp-jan',
          cleaningOpportunities: { primary: 'janitorial' },
          contactName: 'Pat Manager',
          contactEmail: 'pat@example.com',
          contactPhone: '336-555-0199',
        }),
      ],
      'mp-jan'
    );
    await confirmDestination(page, 'janitorial');
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: 'Janitorial Contract Generator' })).toBeVisible();
    await expect(page.getByTestId('prospect-draft-banner')).toContainText('Elm Street Lofts');
    await expect(page.locator('#facilityName')).toHaveValue('Elm Street Lofts');
    await expect(page.locator('#facilityAddress')).toHaveValue('120 N Elm St');
    await expect(page.locator('#city')).toHaveValue('Greensboro');
    await expect(page.locator('#contactName')).toHaveValue('Pat Manager');
    await expect(page.locator('#contactEmail')).toHaveValue('pat@example.com');
    await expect(page.locator('#contactPhone')).toHaveValue('336-555-0199');
  });
});
