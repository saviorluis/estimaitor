import { test, expect } from '@playwright/test';
import {
  contractEmailDelivery,
  generateContractEmailHTML,
  isEmailConfigured,
} from '../../src/lib/emailService';

const SAMPLE = {
  clientName: 'Pat <Sample>',
  clientEmail: 'pat.sample@example.com',
  facilityName: 'Sample Office Park',
  monthlyRate: 4340,
  contractTerm: 12,
  companyName: 'North Glass & Clean',
  companyAddress: '10 Glass St',
  companyCityLine: 'High Point, NC 27265',
  companyPhone: '(336) 555-0199',
  companyEmail: 'office@northglass.example',
  pdfAttachment: { filename: 'contract.pdf', content: 'AAAA' },
};

test('janitorial email uses the company supplied from settings', () => {
  const html = generateContractEmailHTML(SAMPLE);

  expect(html).toContain('North Glass &amp; Clean');
  expect(html).toContain('(336) 555-0199');
  expect(html).toContain('office@northglass.example');
  expect(html).toContain('Pat &lt;Sample&gt;');
  expect(html).not.toContain('Big Bro Pros');
  expect(html).not.toContain('(336) 123-4567');
  expect(html).not.toContain('bids@bigbropros.com');
  expect(html).not.toContain('bigbroprops');
});

test('contract email keeps the verified mailbox from env and replies to the company', () => {
  const previous = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_FROM_EMAIL = 'noreply@mail.example';
  try {
    const delivery = contractEmailDelivery({
      companyName: 'North Glass & Clean',
      companyEmail: 'office@northglass.example',
    });
    expect(delivery).toEqual({
      from: 'North Glass & Clean <noreply@mail.example>',
      replyTo: 'office@northglass.example',
    });
    if (!('error' in delivery)) {
      expect(delivery.from).not.toContain('northglass.example');
      expect(delivery.from).not.toContain('bigbropros');
    }
  } finally {
    if (previous === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = previous;
  }
});

test('a company name with a comma stays a display name on the env mailbox', () => {
  const previous = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_FROM_EMAIL = 'noreply@mail.example';
  try {
    const delivery = contractEmailDelivery({
      companyName: 'North, Glass',
      companyEmail: 'not-an-email',
    });
    expect(delivery).toEqual({
      from: '"North, Glass" <noreply@mail.example>',
    });
  } finally {
    if (previous === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = previous;
  }
});

test('email is not configured without From mailbox or API key', () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevFrom = process.env.RESEND_FROM_EMAIL;
  try {
    process.env.RESEND_API_KEY = '';
    process.env.RESEND_FROM_EMAIL = '';
    expect(isEmailConfigured()).toBe(false);

    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM_EMAIL = '';
    expect(isEmailConfigured()).toBe(false);

    process.env.RESEND_API_KEY = '';
    process.env.RESEND_FROM_EMAIL = 'noreply@mail.example';
    expect(isEmailConfigured()).toBe(false);

    process.env.RESEND_API_KEY = 're_test';
    process.env.RESEND_FROM_EMAIL = 'noreply@mail.example';
    expect(isEmailConfigured()).toBe(true);

    process.env.RESEND_FROM_EMAIL = '';
    expect(contractEmailDelivery({ companyName: 'North Glass', companyEmail: 'office@northglass.example' })).toEqual({
      error: 'Email is not configured',
    });
  } finally {
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = prevFrom;
  }
});
