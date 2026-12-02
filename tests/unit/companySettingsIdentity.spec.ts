import { test, expect } from '@playwright/test';
import {
  COMPANY_SETUP_INCOMPLETE_MESSAGE,
  DEFAULT_LOGO_SRC,
  FALLBACK_COMPANY_SETTINGS,
  companyDisplayName,
  getLogoSrc,
  isCompanyIdentityComplete,
  loadCompanySettings,
  normalizeCompanySettings,
} from '../../src/lib/companySettings';

test.describe('company identity defaults', () => {
  test('fallback has no BBPS contractor branding', () => {
    const blob = JSON.stringify(FALLBACK_COMPANY_SETTINGS);
    expect(blob).not.toContain('Big Brother Property Solutions');
    expect(blob).not.toContain('bigbroprops');
    expect(blob).not.toContain('bigbrotherpropertysolutions');
    expect(blob).not.toContain('bigbropros');
    expect(blob).not.toContain('Eastchester');
    expect(blob).not.toContain('624-7442');
    expect(FALLBACK_COMPANY_SETTINGS.name).toBe('');
    expect(FALLBACK_COMPANY_SETTINGS.address).toBe('');
    expect(FALLBACK_COMPANY_SETTINGS.phone).toBe('');
    expect(FALLBACK_COMPANY_SETTINGS.email).toBe('');
    expect(FALLBACK_COMPANY_SETTINGS.state).toBe('NC');
    expect(FALLBACK_COMPANY_SETTINGS.appName).toBe('EstimAItor');
  });

  test('loadCompanySettings with empty storage returns empty identity (jsdom window stub)', () => {
    const settings = loadCompanySettings();
    expect(settings.name).toBe('');
    expect(settings.email).toBe('');
    expect(JSON.stringify(settings)).not.toContain('Big Brother');
  });

  test('getLogoSrc never injects the legacy default asset path', () => {
    expect(getLogoSrc({ ...FALLBACK_COMPANY_SETTINGS })).toBe('');
    expect(getLogoSrc({ ...FALLBACK_COMPANY_SETTINGS })).not.toBe(DEFAULT_LOGO_SRC);
    expect(
      getLogoSrc({
        ...FALLBACK_COMPANY_SETTINGS,
        logoDataUrl: 'data:image/png;base64,AAAA',
      })
    ).toBe('data:image/png;base64,AAAA');
  });

  test('normalizeCompanySettings does not backfill BBPS into partial saves', () => {
    const normalized = normalizeCompanySettings({ name: 'North Glass Clean' });
    expect(normalized.name).toBe('North Glass Clean');
    expect(normalized.address).toBe('');
    expect(normalized.phone).toBe('');
    expect(normalized.email).toBe('');
    expect(normalized.website).toBe('');
    expect(normalized.state).toBe('NC');
  });

  test('identity complete requires name, address, city line, phone, email; logo optional', () => {
    expect(isCompanyIdentityComplete(FALLBACK_COMPANY_SETTINGS)).toBe(false);
    expect(
      isCompanyIdentityComplete({
        name: 'North Glass Clean',
        address: '10 Glass St',
        city: 'High Point',
        state: 'NC',
        zip: '27265',
        phone: '(336) 555-0199',
        email: 'office@northglass.example',
      })
    ).toBe(true);
    expect(
      isCompanyIdentityComplete({
        name: 'North Glass Clean',
        address: '10 Glass St',
        city: '',
        state: 'NC',
        zip: '',
        phone: '(336) 555-0199',
        email: 'office@northglass.example',
      })
    ).toBe(true);
    expect(
      isCompanyIdentityComplete({
        name: 'North Glass Clean',
        address: '',
        city: 'High Point',
        state: 'NC',
        zip: '27265',
        phone: '(336) 555-0199',
        email: 'office@northglass.example',
      })
    ).toBe(false);
  });

  test('companyDisplayName uses the exact incomplete message', () => {
    expect(companyDisplayName('')).toBe(COMPANY_SETUP_INCOMPLETE_MESSAGE);
    expect(companyDisplayName('   ')).toBe(COMPANY_SETUP_INCOMPLETE_MESSAGE);
    expect(companyDisplayName('North Glass Clean')).toBe('North Glass Clean');
  });
});
