import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'fs';
import { clickExpectingDialog, openEstimator, switchMode } from '../helpers/quote';
import { extractPdfText } from '../helpers/pdfText';
import { pdfContainsRgbPixel, pdfHasImage, pdfImageCount, rgbPng } from '../helpers/pdfImage';

/** Complete contractor Settings required before Email Contract may POST. */
const COMPLETE_COMPANY_SETTINGS = {
  name: 'North Glass Clean',
  address: '10 Glass St',
  city: 'High Point',
  state: 'NC',
  zip: '27265',
  phone: '(336) 555-0199',
  email: 'office@northglass.example',
};

async function seedCompleteCompanySettings(page: Page, extra?: { logo?: string }) {
  await page.addInitScript(
    ({ settings, logo }) => {
      localStorage.setItem('estimaitor_company_settings', JSON.stringify(settings));
      if (logo) localStorage.setItem('estimaitor_company_logo', logo);
    },
    { settings: COMPLETE_COMPANY_SETTINGS, logo: extra?.logo }
  );
}

async function fillContractForm(page: Page) {
  await openEstimator(page);
  await switchMode(page, 'Janitorial Contract');
  await page.locator('#facilityName').fill('Sample Office Park');
  await page.locator('#contactName').fill('Pat Sample');
  await page.locator('#facilityAddress').fill('100 Example Way');
  await page.locator('#city').fill('Greensboro');
  await page.locator('#contactEmail').fill('pat.sample@example.com');
  await page.locator('#contactPhone').fill('(336) 555-0100');
}

test.describe('Janitorial Contract mode', () => {
  // Defaults: office, 5,000 sq ft, 2 bathrooms, weekly, 12-month term.
  // 5,000 x $0.85 + 2 x $45 = $4,340/month; x 12 x (1 - 5%) = $49,476/year.
  test('pricing preview and contract summary match the rate rules', async ({ page }) => {
    await fillContractForm(page);
    await expect(page.getByText('$4,340').first()).toBeVisible();
    await expect(page.getByText('$49,476').first()).toBeVisible();

    await page.getByRole('button', { name: 'Generate Janitorial Contract' }).click();
    await expect(page.getByRole('heading', { name: 'Janitorial Contract Summary' })).toBeVisible();
    await expect(page.getByText('5% contract discount applied').first()).toBeVisible();
  });

  test('contract PDF downloads with facility and monthly rate', async ({ page }) => {
    await fillContractForm(page);
    await page.getByRole('button', { name: 'Generate Janitorial Contract' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: /Download Contract PDF/ }).click(),
    ]);
    expect(download.suggestedFilename()).toBe('Sample_Office_Park_Janitorial_Contract.pdf');
    const pdf = readFileSync((await download.path())!);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const text = extractPdfText(pdf);
    expect(text).toContain('Sample Office Park');
    expect(text).toContain('Company setup incomplete — add your business information in Settings.');
    expect(text).not.toContain('Big Brother Property Solutions');
    expect(text).not.toContain('Big Bro Pros');
    expect(text).not.toContain('bigbroprops');
    expect(text).toMatch(/4,340/);
    expect(pdfHasImage(pdf)).toBe(false);
    expect(pdfContainsRgbPixel(pdf, [0x11, 0xe4, 0x7a])).toBe(false);
  });

  test('contract PDF embeds the logo saved in company settings', async ({ page }) => {
    const selected: [number, number, number] = [0x11, 0xe4, 0x7a];
    const logo = `data:image/png;base64,${rgbPng(...selected).toString('base64')}`;
    await seedCompleteCompanySettings(page, { logo });

    await fillContractForm(page);
    await page.getByRole('button', { name: 'Generate Janitorial Contract' }).click();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.getByRole('button', { name: /Download Contract PDF/ }).click(),
    ]);
    const pdf = readFileSync((await download.path())!);
    const text = extractPdfText(pdf);
    expect(text).toContain('North Glass Clean');
    expect(text).not.toContain('Company setup incomplete');
    expect(pdfImageCount(pdf)).toBe(1);
    expect(pdfContainsRgbPixel(pdf, selected)).toBe(true);
  });

  test('Email Contract is blocked when company settings are incomplete', async ({ page }) => {
    await fillContractForm(page);
    await page.getByRole('button', { name: 'Generate Janitorial Contract' }).click();

    let posted = false;
    await page.route('**/api/email', async (route) => {
      posted = true;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    const dialog = await clickExpectingDialog(page, page.getByRole('button', { name: /Email Contract/ }));
    expect(dialog.message()).toContain('Company setup incomplete');
    expect(posted).toBe(false);
  });

  test('Email Contract posts a contract payload with the PDF attached to /api/email', async ({ page }) => {
    await seedCompleteCompanySettings(page);
    await fillContractForm(page);
    await page.getByRole('button', { name: 'Generate Janitorial Contract' }).click();

    let body: any;
    await page.route('**/api/email', async (route) => {
      body = route.request().postDataJSON();
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ success: true }) });
    });
    const dialog = await clickExpectingDialog(page, page.getByRole('button', { name: /Email Contract/ }));
    expect(dialog.message()).toBe('Contract sent successfully!');

    expect(body.type).toBe('contract');
    expect(body.data.clientEmail).toBe('pat.sample@example.com');
    expect(body.data.clientName).toBe('Pat Sample');
    expect(body.data.facilityName).toBe('Sample Office Park');
    expect(body.data.monthlyRate).toBe(4340);
    expect(body.data.contractTerm).toBe(12);
    expect(body.data.companyName).toBe(COMPLETE_COMPANY_SETTINGS.name);
    expect(body.data.companyAddress).toBe(COMPLETE_COMPANY_SETTINGS.address);
    expect(body.data.companyCityLine).toBe('High Point, NC 27265');
    expect(body.data.companyPhone).toBe(COMPLETE_COMPANY_SETTINGS.phone);
    expect(body.data.companyEmail).toBe(COMPLETE_COMPANY_SETTINGS.email);
    expect(body.data.pdfAttachment.filename).toBe('Sample_Office_Park_Contract.pdf');
    expect(Buffer.from(body.data.pdfAttachment.content, 'base64').subarray(0, 5).toString('latin1')).toBe('%PDF-');
  });

  test('daily, biweekly, and monthly frequencies keep the weekly base and change only the frequency factor', async ({ page }) => {
    // Office default: 5,000 x $0.85 + 2 x $45 = $4,340 before frequency. 12-month annual takes 5% off.
    await fillContractForm(page);

    await page.locator('#serviceFrequency').selectOption('daily');
    await expect(page.getByText('$19,530', { exact: true })).toBeVisible();
    await expect(page.getByText('$222,642', { exact: true })).toBeVisible();

    await page.locator('#serviceFrequency').selectOption('bi_weekly');
    await expect(page.getByText('$2,604', { exact: true })).toBeVisible();
    await expect(page.getByText('$29,685.6', { exact: true })).toBeVisible();

    await page.locator('#serviceFrequency').selectOption('monthly');
    await expect(page.getByText('$1,302', { exact: true })).toBeVisible();
    await expect(page.getByText('$14,842.8', { exact: true })).toBeVisible();
  });

  test('6, 24, and 36 month terms discount the annual total and leave the monthly rate unchanged', async ({ page }) => {
    await fillContractForm(page);

    await page.locator('#contractLength').selectOption('6');
    await expect(page.getByText('$4,340', { exact: true })).toBeVisible();
    await expect(page.getByText('$52,080', { exact: true })).toBeVisible();

    await page.locator('#contractLength').selectOption('24');
    await expect(page.getByText('$4,340', { exact: true })).toBeVisible();
    await expect(page.getByText('$46,872', { exact: true })).toBeVisible();
    await expect(page.getByText('10% contract discount applied')).toBeVisible();

    await page.locator('#contractLength').selectOption('36');
    await expect(page.getByText('$4,340', { exact: true })).toBeVisible();
    await expect(page.getByText('$44,268', { exact: true })).toBeVisible();
    await expect(page.getByText('15% contract discount applied')).toBeVisible();
  });

  test('room pricing uses the office room rate plus bathrooms', async ({ page }) => {
    // 15 rooms x $125 + 2 x $45 = $1,965/month. 12 months at 5% off = $22,401/year.
    await fillContractForm(page);
    await page.locator('#measurementType').selectOption('room_count');
    await expect(page.getByText('$1,965', { exact: true })).toBeVisible();
    await expect(page.getByText('$22,401', { exact: true })).toBeVisible();
    await expect(page.getByText('$131.00/room')).toBeVisible();

    await page.getByRole('button', { name: 'Generate Janitorial Contract' }).click();
    await expect(page.getByRole('heading', { name: 'Janitorial Contract Summary' })).toBeVisible();
    await expect(page.getByText('$1,965', { exact: true })).toHaveCount(2);
    await expect(page.getByText('$22,401', { exact: true })).toHaveCount(2);
  });

  test('real /api/email accepts the page payload (24-month term) and reports email not configured', async ({ page }) => {
    // Complete contractor Settings so the client passes identity checks and POSTs.
    // Playwright webServer keeps RESEND_API_KEY / RESEND_FROM_EMAIL empty → server 503.
    await seedCompleteCompanySettings(page);
    await fillContractForm(page);
    await page.locator('#contractLength').selectOption('24');
    await page.getByRole('button', { name: 'Generate Janitorial Contract' }).click();
    const dialog = await clickExpectingDialog(page, page.getByRole('button', { name: /Email Contract/ }), {
      timeout: 30_000,
    });
    expect(dialog.message()).toBe('Error sending email: Email is not configured');
  });
});
