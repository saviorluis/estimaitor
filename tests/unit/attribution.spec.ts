import { readFileSync } from 'fs';
import { join } from 'path';
import { test, expect } from '@playwright/test';
import React from 'react';
import { pdf } from '@react-pdf/renderer';
import QuotePDF from '../../src/components/QuotePDF';
import InvoicePDF from '../../src/components/InvoicePDF';
import WorkOrderPDF from '../../src/components/WorkOrderPDF';
import WorkOrderPDFSpanish from '../../src/components/WorkOrderPDFSpanish';
import PurchaseOrderPDF from '../../src/components/PurchaseOrderPDF';
import ChangeOrderPDF from '../../src/components/ChangeOrderPDF';
import ContractPDF from '../../src/components/ContractPDF';
import { calculateEstimate } from '../../src/lib/estimator';
import { DOCUMENT_ATTRIBUTION } from '../../src/lib/attribution';
import { buildProposal, formatProposalTerms } from '../../src/lib/proposals';
import type { FormData } from '../../src/lib/types';
import { extractPdfPageTexts, extractPdfText } from '../helpers/pdfText';

const NC_TAX = 0.07;
const LOGO_SRC = `data:image/png;base64,${readFileSync(join(process.cwd(), 'public/assets/logo.png')).toString('base64')}`;
const CONTRACTOR = 'North Glass Clean';

const companyInfo = {
  name: CONTRACTOR,
  address: '10 Glass St',
  city: 'High Point, NC 27265',
  phone: '(336) 555-0199',
  email: 'office@northglass.example',
  website: 'northglass.example',
  logoSrc: LOGO_SRC,
};

function form(overrides: Partial<FormData> = {}): FormData {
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
    projectName: 'Sample Office Fitout',
    projectStreet: '12 Main St',
    projectCity: 'High Point',
    projectState: 'NC',
    projectZip: '27265',
    clientName: 'Sample Client',
    ...overrides,
  };
}

function windowForm(): FormData {
  return form({
    projectType: 'other',
    cleaningType: 'window_cleaning_only',
    numberOfWindows: 10,
    windowCustomerType: 'commercial',
    windowServiceSides: 'exterior',
    projectName: 'Main Street Storefront',
  });
}

async function render(element: React.ReactElement) {
  const blob = await pdf(element).toBlob();
  return Buffer.from(await blob.arrayBuffer());
}

function expectOnce(name: string, bytes: Buffer) {
  const text = extractPdfText(bytes).replace(/\s+/g, ' ');
  const pages = extractPdfPageTexts(bytes).map((page) => page.replace(/\s+/g, ' '));
  const onPages = pages.filter((page) => page.includes(DOCUMENT_ATTRIBUTION));
  expect(text.split(DOCUMENT_ATTRIBUTION).length - 1, name).toBe(1);
  expect(onPages, name).toHaveLength(1);
  expect(text, name).toContain(CONTRACTOR);
  expect(text, name).not.toContain('Vulcon Dynamics Group |');
  return text;
}

test.describe('document attribution', () => {
  test('each customer PDF credits JAC and Vulcon once and keeps the contractor', async () => {
    const estimate = calculateEstimate(form(), NC_TAX);
    const windowEstimate = calculateEstimate(windowForm(), NC_TAX);
    const windowProposal = buildProposal(windowForm(), windowEstimate, { preTaxSubtotal: windowEstimate.totalBeforeMarkup });
    const quoteInfo = {
      quoteNumber: 'Q-2026-121',
      date: '10/17/2026',
      validUntil: '11/16/2026',
      projectName: 'Sample Office Fitout',
      projectAddress: '12 Main St, High Point, NC 27265',
      notes: '',
      terms: 'Payment Terms: Net 15',
      total: estimate.totalPrice,
    };
    const clientInfo = {
      name: 'Sample Client',
      company: 'Sample Client LLC',
      address: '12 Main St, High Point, NC 27265',
      email: 'client@example.com',
      phone: '336-555-0100',
    };

    const documents: Array<[string, React.ReactElement]> = [
      ['quote', React.createElement(QuotePDF, {
        estimateData: estimate,
        formData: form(),
        preTaxSubtotal: estimate.totalBeforeMarkup,
        companyInfo,
        clientInfo,
        quoteInfo,
      })],
      ['window quote', React.createElement(QuotePDF, {
        estimateData: windowEstimate,
        formData: windowForm(),
        preTaxSubtotal: windowProposal?.amounts.subtotal ?? windowEstimate.totalBeforeMarkup,
        companyInfo,
        clientInfo,
        quoteInfo: {
          ...quoteInfo,
          projectName: 'Main Street Storefront',
          terms: windowProposal ? formatProposalTerms(windowProposal.terms) : quoteInfo.terms,
        },
        proposal: windowProposal,
      })],
      ['invoice', React.createElement(InvoicePDF, {
        estimateData: estimate,
        formData: form(),
        companyInfo,
        quoteInfo,
        invoiceInfo: {
          invoiceNumber: 'Q-2026-121',
          date: '10/17/2026',
          dueDate: '11/01/2026',
          paymentTerms: 'Payment is due on completion.',
        },
        clientInfo,
      })],
      ['work order', React.createElement(WorkOrderPDF, {
        estimateData: estimate,
        formData: form(),
        companyInfo,
        quoteInfo,
      })],
      ['spanish work order', React.createElement(WorkOrderPDFSpanish, {
        estimateData: windowEstimate,
        formData: windowForm(),
        companyInfo,
        quoteInfo,
        proposal: windowProposal,
      })],
      ['purchase order', React.createElement(PurchaseOrderPDF, {
        estimateData: estimate,
        formData: form(),
        companyInfo,
        quoteInfo,
      })],
      ['change order', React.createElement(ChangeOrderPDF, {
        formData: form(),
        companyInfo,
        clientInfo,
        changeOrderInfo: {
          orderNumber: 'Q-2026-121',
          date: '10/17/2026',
          projectName: 'Sample Office Fitout',
          projectAddress: '12 Main St, High Point, NC 27265',
        },
      })],
      ['window change order', React.createElement(ChangeOrderPDF, {
        formData: windowForm(),
        companyInfo,
        clientInfo,
        changeOrderInfo: {
          orderNumber: 'Q-2026-121',
          date: '10/17/2026',
          projectName: 'Main Street Storefront',
          projectAddress: '100 Main St, High Point, NC 27260',
        },
      })],
      ['janitorial contract', React.createElement(ContractPDF, {
        companyInfo,
        contractNumber: 'C-100',
        formData: {
          facilityName: 'Sample Office Park',
          facilityAddress: '12 Main St',
          city: 'High Point',
          state: 'NC',
          contactName: 'Pat Sample',
          contactEmail: 'client@example.com',
          contactPhone: '336-555-0100',
          buildingType: 'office',
          measurementType: 'square_footage',
          squareFootage: 5000,
          bathroomCount: 2,
          floorType: 'mixed',
          serviceFrequency: 'weekly',
          serviceDays: ['monday'],
          serviceTime: 'morning',
          contractLength: 12,
          startDate: '2026-11-01',
        },
        contractData: {
          monthlyRate: 4340,
          annualRate: 49476,
          serviceScope: { daily: ['Lobby'], weekly: ['Offices'], monthly: ['Glass'], quarterly: ['Floors'] },
          schedule: { frequency: 'weekly', days: ['monday'], time: 'morning', estimatedHours: 4 },
          contractTerms: {
            length: 12,
            startDate: '2026-11-01',
            monthlyRate: 4340,
            annualDiscount: 5,
            escalationClause: 'Rates stay fixed for the term.',
          },
        },
      })],
    ];

    for (const [name, element] of documents) {
      const text = expectOnce(name, await render(element));
      if (name === 'invoice') {
        expect(text).toContain(`Please make checks payable to: ${CONTRACTOR}`);
      }
    }
  });
});
