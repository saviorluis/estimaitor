import { test, expect, type Page } from '@playwright/test';
import { EXAMPLE_JAC_RESEARCH_CSV } from '../../src/lib/prospects/csvImport';
import type { ManualProspect } from '../../src/lib/prospects/types';
import path from 'path';
import fs from 'fs';
import os from 'os';

const PROSPECTS_KEY = 'estimaitor_pi_prospects_v1';
const HANDOFF_KEY = 'estimaitor_pi_estimate_handoff_v1';

async function openProspects(page: Page) {
  await page.goto('/prospects');
  await page.getByRole('heading', { level: 1, name: 'Prospects' }).waitFor();
  await expect(page.getByTestId('prospects-loading')).toHaveCount(0);
}

function writeTempCsv(contents: string): string {
  const file = path.join(os.tmpdir(), `jac-research-v1-${Date.now()}.csv`);
  fs.writeFileSync(file, contents, 'utf8');
  return file;
}

test.describe('JAC Research CSV V1 import', () => {
  test('imports accepted rows, flags duplicates, and keeps quote handoff working', async ({ page }) => {
    await openProspects(page);
    await page.evaluate((key) => window.localStorage.removeItem(key), PROSPECTS_KEY);
    await openProspects(page);

    await page.getByTestId('open-csv-import').click();
    await expect(page.getByTestId('prospect-csv-import')).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('csv-download-template').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('jac-research-csv-v1-example.csv');

    const file = writeTempCsv(EXAMPLE_JAC_RESEARCH_CSV);
    await page.getByTestId('csv-file-input').setInputFiles(file);
    await expect(page.getByTestId('csv-preview-summary')).toBeVisible();
    await expect(page.getByTestId('csv-preview-summary')).toContainText('Accepted:');
    await page.getByTestId('csv-confirm-import').click();
    await expect(page.getByTestId('csv-import-done')).toBeVisible();
    await page.getByTestId('csv-close-done').click();

    await expect(page.getByText('Elm Street Lofts')).toBeVisible();
    await expect(page.getByText('Imported').first()).toBeVisible();

    // Search / filter still work on imported data.
    await page.locator('#prospect-search').fill('Elm');
    await expect(page.getByText('Elm Street Lofts')).toBeVisible();
    await expect(page.getByText('Oak Lane Residence')).toHaveCount(0);

    // Open detail and start quote handoff — pricing path untouched.
    await page.locator('#prospect-search').fill('');
    await page.getByText('Elm Street Lofts').click();
    await expect(page.getByTestId('prospect-detail')).toHaveAttribute('data-origin', 'import');
    await expect(page.getByTestId('import-provenance')).toContainText('rec-0001');
    await page.getByRole('button', { name: 'Make Quote' }).click();
    await expect(page.getByTestId('cleaning-opportunity-picker')).toBeVisible();
    await page.getByTestId('quote-destination').selectOption('window_cleaning');
    await page.getByTestId('confirm-quote-destination').click();
    await expect(page).toHaveURL('/');
    await expect(page.getByTestId('prospect-draft-banner')).toBeVisible();

    const handoff = await page.evaluate((key) => window.localStorage.getItem(key), HANDOFF_KEY);
    // Handoff is consumed on load; banner proves it applied. Stored prospects remain import-origin.
    expect(handoff).toBeNull();
    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || 'null'), PROSPECTS_KEY);
    expect(stored.prospects.some((p: ManualProspect) => p.dataOrigin === 'import' && p.name === 'Elm Street Lofts')).toBe(true);

    // Re-import same file → duplicates flagged, no silent overwrite.
    await page.goto('/prospects');
    await expect(page.getByTestId('prospects-loading')).toHaveCount(0);
    const before = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || '{"prospects":[]}').prospects.length, PROSPECTS_KEY);
    await page.getByTestId('open-csv-import').click();
    const file2 = writeTempCsv(EXAMPLE_JAC_RESEARCH_CSV);
    await page.getByTestId('csv-file-input').setInputFiles(file2);
    await expect(page.getByTestId('csv-preview-summary')).toContainText('Duplicates flagged');
    await page.getByTestId('csv-cancel-preview').click();
    const after = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || '{"prospects":[]}').prospects.length, PROSPECTS_KEY);
    expect(after).toBe(before);
  });

  test('shows clear errors for invalid rows and missing required fields', async ({ page }) => {
    await openProspects(page);
    await page.getByTestId('open-csv-import').click();
    const bad = writeTempCsv(`name,address,latitude,longitude,collected_at
,"not a full address",10,20,2099-01-01
`);
    await page.getByTestId('csv-file-input').setInputFiles(bad);
    await expect(page.getByTestId('csv-preview-summary')).toBeVisible();
    await expect(page.getByTestId('csv-row-2')).toHaveAttribute('data-status', 'rejected');
    await expect(page.getByTestId('csv-confirm-import')).toBeDisabled();
  });

  test('blank property_type imports as unclassified and blocks Make Quote until classified', async ({ page }) => {
    await openProspects(page);
    await page.evaluate((key) => window.localStorage.removeItem(key), PROSPECTS_KEY);
    await openProspects(page);

    await page.getByTestId('open-csv-import').click();
    const file = writeTempCsv(`name,address,property_type
Bare Lot,"18 Oak Ln, High Point, NC 27265",
`);
    await page.getByTestId('csv-file-input').setInputFiles(file);
    await expect(page.getByTestId('csv-preview-summary')).toContainText('Accepted:');
    await expect(page.getByTestId('csv-row-2')).toContainText(/unclassified/i);
    await page.getByTestId('csv-confirm-import').click();
    await page.getByTestId('csv-close-done').click();

    await page.getByText('Bare Lot').click();
    await expect(page.getByTestId('prospect-detail')).toContainText('Unclassified');
    await expect(page.getByTestId('make-quote')).toBeDisabled();
    await expect(page.getByTestId('prospect-detail')).toContainText(/Classify this prospect/i);

    const stored = await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key) || 'null'), PROSPECTS_KEY);
    const bare = stored.prospects.find((p: ManualProspect) => p.name === 'Bare Lot');
    expect(bare?.propertyType).toBe('unclassified');
    expect(bare?.dataOrigin).toBe('import');
  });
});
