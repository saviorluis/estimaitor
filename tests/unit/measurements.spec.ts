import { test, expect } from '@playwright/test';
import {
  applyBackup,
  collectBackup,
  readBackupText,
  type BackupStorage,
} from '../../src/lib/backup';
import { calculateEstimate } from '../../src/lib/estimator';
import { SALES_TAX_RATE } from '../../src/lib/salesTax';
import {
  applyLegacyWriteThrough,
  editPreliminary,
  enterPreliminary,
  markVerified,
  replaceVerified,
  resolvePricingInputs,
  returnVerifiedToUnverified,
} from '../../src/lib/prospects/measurements';
import {
  buildManualProspect,
  draftFromProspect,
  emptyDraft,
  validateDraft,
  type ProspectDraft,
} from '../../src/lib/prospects/manualProspectForm';
import { isManualProspect, readManualProspects, writeManualProspects } from '../../src/lib/prospects/manualStore';
import { mergeEdit } from '../../src/lib/prospects/manualUpdates';
import {
  buildDraftEstimateHandoff,
  formValuesFromHandoff,
} from '../../src/lib/prospects/estimateHandoff';
import { prospectPricePreview } from '../../src/lib/prospects/pricePreview';
import type { DualMeasurement, ManualProspect } from '../../src/lib/prospects/types';
import type { FormData } from '../../src/lib/types';
import {
  EXAMPLE_JAC_RESEARCH_CSV,
  previewJacResearchCsv,
  selectImportableProspects,
} from '../../src/lib/prospects/csvImport';

const TODAY = '2026-10-15';

class MemoryStorage {
  data = new Map<string, string>();
  getItem(key: string) {
    return this.data.has(key) ? this.data.get(key)! : null;
  }
  setItem(key: string, value: string) {
    this.data.set(key, value);
  }
  removeItem(key: string) {
    this.data.delete(key);
  }
}

function backupMemory(initial: Record<string, string> = {}): BackupStorage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = value;
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

const validDraft = (overrides: Partial<ProspectDraft> = {}): ProspectDraft => ({
  ...emptyDraft(TODAY),
  street: '120 N Elm St',
  city: 'Greensboro',
  state: 'NC',
  zip: '27401',
  propertyType: 'commercial',
  sourceType: 'drive_by',
  sourceNote: 'Walked the block',
  ...overrides,
});

function base(overrides: Partial<ManualProspect> = {}): ManualProspect {
  return {
    kind: 'manual',
    id: 'mp-measure',
    dataOrigin: 'manual',
    propertyType: 'commercial',
    address: { line1: '120 N Elm St', city: 'Greensboro', state: 'NC', zip: '27401' },
    source: { type: 'site_visit', note: 'Walkthrough' },
    researchedAt: '2026-10-01',
    status: 'ready_to_quote',
    referenceUrls: [],
    name: 'Elm Street Lofts',
    createdAt: '2026-10-01T12:00:00.000Z',
    updatedAt: '2026-10-01T12:00:00.000Z',
    ...overrides,
  };
}

test.describe('Dual measurement persistence and verification', () => {
  test('both slots persist; verify does not delete preliminary; preliminary edit does not change verified', () => {
    let measure: DualMeasurement<number> = enterPreliminary(undefined, {
      value: 7500,
      source: 'listing',
      confidence: 'low',
      note: 'from flyer',
    });
    measure = markVerified(measure, '2026-10-16');
    expect(measure.preliminary).toEqual({ value: 7500, source: 'listing', confidence: 'low', note: 'from flyer' });
    expect(measure.verified).toMatchObject({ value: 7500, source: 'listing', verifiedAt: '2026-10-16', note: 'from flyer' });
    expect(measure.verifiedHistory).toBeUndefined();

    measure = editPreliminary(measure, { value: 7200, source: 'drive_by', note: 'updated walk-by' });
    expect(measure.preliminary).toEqual({ value: 7200, source: 'drive_by', note: 'updated walk-by' });
    expect(measure.verified).toMatchObject({ value: 7500, source: 'listing', verifiedAt: '2026-10-16', note: 'from flyer' });
    expect(measure.verifiedHistory).toBeUndefined();

    const stored = applyLegacyWriteThrough(
      base({
        squareFootageMeasure: measure,
        estimatorProjectTypeMeasure: markVerified(
          enterPreliminary(undefined, { value: 'retail', source: 'site_visit' }),
          '2026-10-16'
        ),
        officeDistanceMeasure: enterPreliminary(undefined, { value: 12, source: 'contractor_entered' }),
      })
    );
    expect(isManualProspect(stored)).toBe(true);
    const storage = new MemoryStorage();
    expect(writeManualProspects(storage, [stored]).ok).toBe(true);
    const read = readManualProspects(storage);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.prospects[0].squareFootageMeasure?.preliminary?.value).toBe(7200);
    expect(read.prospects[0].squareFootageMeasure?.verified?.value).toBe(7500);
    expect(read.prospects[0].estimatorProjectTypeMeasure?.verified?.value).toBe('retail');
    expect(read.prospects[0].officeDistanceMeasure?.preliminary?.value).toBe(12);
  });

  test('source and confidence never auto-verify; Save-equivalent preliminary write stays unverified', () => {
    const preliminary = enterPreliminary(undefined, {
      value: 8000,
      source: 'trusted_document',
      confidence: 'high',
    });
    expect(preliminary.verified).toBeUndefined();
    const { fields } = validateDraft(
      validDraft({
        squareFootage: '8000',
        squareFootageSource: 'trusted_document',
        squareFootageConfidence: 'high',
      }),
      TODAY
    );
    expect(fields?.squareFootageMeasure?.preliminary).toMatchObject({
      value: 8000,
      source: 'trusted_document',
      confidence: 'high',
    });
    expect(fields?.squareFootageMeasure?.verified).toBeUndefined();
    expect(fields?.squareFootage).toBe(8000);
  });

  test('replace and unverify append previous verified value, source, verifiedAt, and note', () => {
    let measure = markVerified(
      enterPreliminary(undefined, { value: 8000, source: 'site_visit', note: 'laser' }),
      '2026-10-10'
    );
    const preliminary = measure.preliminary;
    measure = replaceVerified(measure, { value: 8200, source: 'trusted_document', note: 'as-built' }, '2026-10-18');
    expect(measure.preliminary).toEqual(preliminary);
    expect(measure.verified).toMatchObject({ value: 8200, source: 'trusted_document', verifiedAt: '2026-10-18', note: 'as-built' });
    expect(measure.verifiedHistory).toEqual([
      {
        value: 8000,
        source: 'site_visit',
        verifiedAt: '2026-10-10',
        note: 'laser',
        recordedAt: '2026-10-18',
        reason: 'replaced',
      },
    ]);

    measure = returnVerifiedToUnverified(measure, '2026-10-19');
    expect(measure.verified).toBeUndefined();
    expect(measure.preliminary).toEqual(preliminary);
    expect(measure.verifiedHistory).toHaveLength(2);
    expect(measure.verifiedHistory?.[1]).toEqual({
      value: 8200,
      source: 'trusted_document',
      verifiedAt: '2026-10-18',
      note: 'as-built',
      recordedAt: '2026-10-19',
      reason: 'unverified',
    });
  });

  test('a second replace appends another entry and leaves earlier history unchanged', () => {
    let measure = markVerified(enterPreliminary(undefined, { value: 8000, source: 'site_visit', note: 'first' }), '2026-10-10');
    measure = replaceVerified(measure, { value: 8100, source: 'past_job', note: 'second' }, '2026-10-11');
    const firstHistory = measure.verifiedHistory![0];
    measure = replaceVerified(measure, { value: 8300, source: 'client_provided', note: 'third' }, '2026-10-12');
    expect(measure.verifiedHistory).toHaveLength(2);
    expect(measure.verifiedHistory![0]).toEqual(firstHistory);
    expect(measure.verifiedHistory![1]).toMatchObject({ value: 8100, source: 'past_job', note: 'second', reason: 'replaced' });
    expect(measure.verified?.value).toBe(8300);
    expect(measure.preliminary?.value).toBe(8000);

    const edited = editPreliminary(measure, { value: 7900, source: 'listing' });
    expect(edited.verifiedHistory).toEqual(measure.verifiedHistory);
    expect(edited.verified?.value).toBe(8300);
  });
});

test.describe('Resolver precedence and legacy write-through', () => {
  test('verified in range wins, then preliminary, then legacy as preliminary; missing otherwise', () => {
    const both = resolvePricingInputs(
      base({
        squareFootage: 7500,
        squareFootageMeasure: {
          preliminary: { value: 7500, source: 'listing' },
          verified: { value: 8000, source: 'site_visit', verifiedAt: '2026-10-16' },
        },
        officeDistanceMeasure: { preliminary: { value: 9, source: 'drive_by' } },
        distanceFromOffice: 40,
        estimatorProjectTypeMeasure: { preliminary: { value: 'retail', source: 'contractor_entered' } },
        propertyType: 'commercial',
        researchProjectType: 'office',
      })
    );
    expect(both.squareFootage).toMatchObject({ value: 8000, tier: 'verified', slot: 'verified' });
    expect(both.officeDistance).toMatchObject({ value: 9, tier: 'preliminary', slot: 'preliminary' });
    expect(both.estimatorProjectType).toMatchObject({ value: 'retail', tier: 'preliminary' });

    const legacy = resolvePricingInputs(base({ squareFootage: 6400, distanceFromOffice: 11, researchProjectType: 'office' }));
    expect(legacy.squareFootage).toEqual({
      value: 6400,
      tier: 'preliminary',
      source: 'legacy_unspecified',
      slot: 'legacy',
    });
    expect(legacy.officeDistance).toEqual({
      value: 11,
      tier: 'preliminary',
      source: 'legacy_unspecified',
      slot: 'legacy',
    });
    expect(legacy.estimatorProjectType).toBeUndefined();

    const missing = resolvePricingInputs(base({ propertyType: 'commercial', researchProjectType: 'office' }));
    expect(missing).toEqual({});
  });

  test('out-of-range verified falls through; commercial and research labels never become ProjectType', () => {
    const resolved = resolvePricingInputs(
      base({
        propertyType: 'commercial',
        researchProjectType: 'office',
        squareFootageMeasure: {
          verified: { value: 50, source: 'site_visit', verifiedAt: '2026-10-16' },
          preliminary: { value: 5000, source: 'listing' },
        },
      })
    );
    expect(resolved.squareFootage).toMatchObject({ value: 5000, slot: 'preliminary' });
    expect(resolved.estimatorProjectType).toBeUndefined();
  });

  test('verified 8000 plus preliminary 7500 writes legacy squareFootage 8000; Stage A still reads distanceFromOffice', () => {
    const written = applyLegacyWriteThrough(
      base({
        squareFootageMeasure: {
          preliminary: { value: 7500, source: 'listing' },
          verified: { value: 8000, source: 'site_visit', verifiedAt: '2026-10-16' },
        },
        officeDistanceMeasure: {
          preliminary: { value: 18, source: 'drive_by' },
          verified: { value: 15, source: 'site_visit', verifiedAt: '2026-10-16' },
        },
        cleaningOpportunities: { primary: 'window_cleaning' },
        standardWindows: 18,
        largeWindows: 2,
        highAccessWindows: 0,
        windowServiceSides: 'interior_exterior',
      })
    );
    expect(written.squareFootage).toBe(8000);
    expect(written.distanceFromOffice).toBe(15);

    const preview = prospectPricePreview(written);
    expect(preview.status).toBe('ready');
    const form: FormData = {
      projectType: 'office',
      cleaningType: 'window_cleaning_only',
      squareFootage: 0,
      hasVCT: false,
      vctSquareFootage: 0,
      distanceFromOffice: written.distanceFromOffice!,
      gasPrice: 3.5,
      applyMarkup: true,
      stayingOvernight: false,
      numberOfNights: 1,
      numberOfCleaners: 3,
      urgencyLevel: 1,
      needsPressureWashing: false,
      pressureWashingServices: [],
      pressureWashingArea: 0,
      pressureWashingType: 'soft_wash',
      needsWindowCleaning: false,
      numberOfWindows: 18,
      numberOfLargeWindows: 2,
      numberOfHighAccessWindows: 0,
      windowCustomerType: 'commercial',
      windowServiceSides: 'interior_exterior',
      windowCondition: 'standard',
      numberOfDisplayCases: 0,
    };
    expect(preview.amount).toBe(calculateEstimate(form, SALES_TAX_RATE).totalPrice);
  });

  test('neither in-range slot omits the legacy number and does not invent a default', () => {
    const written = applyLegacyWriteThrough(
      base({
        squareFootage: 8000,
        squareFootageMeasure: { preliminary: { value: 50, source: 'listing' } },
        distanceFromOffice: 12,
        officeDistanceMeasure: { preliminary: { value: 900, source: 'listing' } },
      })
    );
    expect(written.squareFootage).toBeUndefined();
    expect(written.distanceFromOffice).toBeUndefined();
  });
});

test.describe('Form save, old records, backup, CSV, quotes, estimator', () => {
  test('form save writes dual preliminary values and write-through without verifying', () => {
    const { fields, errors } = validateDraft(
      validDraft({
        squareFootage: '24,000',
        estimatorProjectType: 'restaurant',
        distanceFromOffice: '7.5',
      }),
      TODAY
    );
    expect(errors).toEqual({});
    expect(fields?.squareFootageMeasure?.preliminary).toMatchObject({ value: 24000, source: 'contractor_entered' });
    expect(fields?.squareFootageMeasure?.verified).toBeUndefined();
    expect(fields?.estimatorProjectTypeMeasure?.preliminary?.value).toBe('restaurant');
    expect(fields?.officeDistanceMeasure?.preliminary?.value).toBe(7.5);
    expect(fields?.squareFootage).toBe(24000);
    expect(fields?.distanceFromOffice).toBe(7.5);
    expect(fields).not.toHaveProperty('researchProjectType');
  });

  test('editing a verified record through the form keeps verified and history when preliminary changes', () => {
    const stored = applyLegacyWriteThrough(
      base({
        squareFootageMeasure: {
          preliminary: { value: 7500, source: 'listing' },
          verified: { value: 8000, source: 'site_visit', verifiedAt: '2026-10-16', note: 'laser' },
          verifiedHistory: [
            {
              value: 7000,
              source: 'drive_by',
              verifiedAt: '2026-10-01',
              recordedAt: '2026-10-10',
              reason: 'replaced',
            },
          ],
        },
      })
    );
    const draft = { ...draftFromProspect(stored), squareFootage: '7600' };
    const { fields } = validateDraft(draft, TODAY);
    const edited = buildManualProspect(fields!, { id: stored.id, createdAt: stored.createdAt, updatedAt: stored.updatedAt });
    const merged = mergeEdit(stored, edited);
    expect(merged.squareFootageMeasure?.preliminary?.value).toBe(7600);
    expect(merged.squareFootageMeasure?.verified).toMatchObject({ value: 8000, note: 'laser' });
    expect(merged.squareFootageMeasure?.verifiedHistory).toHaveLength(1);
    expect(merged.squareFootage).toBe(8000);
  });

  test('old records without dual fields remain valid and resolve as preliminary', () => {
    const old = base({ squareFootage: 12000, distanceFromOffice: 8, researchProjectType: 'office' });
    expect(isManualProspect(old)).toBe(true);
    expect(old.squareFootageMeasure).toBeUndefined();
    const resolved = resolvePricingInputs(old);
    expect(resolved.squareFootage?.tier).toBe('preliminary');
    expect(resolved.officeDistance?.source).toBe('legacy_unspecified');
    expect(resolved.estimatorProjectType).toBeUndefined();
    const storage = new MemoryStorage();
    writeManualProspects(storage, [old]);
    expect(readManualProspects(storage)).toEqual({ ok: true, prospects: [old] });
  });

  test('isManualProspect rejects a malformed dual field and accepts an omitted history array', () => {
    expect(isManualProspect(base({ squareFootageMeasure: { preliminary: { value: 8000, source: 'listing' } } }))).toBe(true);
    expect(
      isManualProspect(
        base({
          squareFootageMeasure: { verified: { value: 8000, source: 'site_visit' } as DualMeasurement<number>['verified'] },
        })
      )
    ).toBe(false);
  });

  test('backup and restore keep the complete verifiedHistory array', () => {
    const prospect = applyLegacyWriteThrough(
      base({
        squareFootageMeasure: {
          preliminary: { value: 7500, source: 'listing' },
          verified: { value: 8300, source: 'client_provided', verifiedAt: '2026-10-12', note: 'third' },
          verifiedHistory: [
            { value: 8000, source: 'site_visit', verifiedAt: '2026-10-10', note: 'first', recordedAt: '2026-10-11', reason: 'replaced' },
            { value: 8100, source: 'past_job', verifiedAt: '2026-10-11', note: 'second', recordedAt: '2026-10-12', reason: 'replaced' },
          ],
        },
      })
    );
    const source = backupMemory({
      estimaitor_pi_prospects_v1: JSON.stringify({ version: 1, prospects: [prospect] }),
    });
    const backup = collectBackup(source, new Date('2026-11-10T15:00:00.000Z'));
    expect(backup.backupVersion).toBe(1);
    const destination = backupMemory();
    const read = readBackupText(JSON.stringify(backup));
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(applyBackup(destination, read.backup)).toEqual({ ok: true });
    const restored = JSON.parse(destination.getItem('estimaitor_pi_prospects_v1') || '{}');
    expect(restored.version).toBe(1);
    expect(restored.prospects[0].squareFootageMeasure.verifiedHistory).toEqual(prospect.squareFootageMeasure?.verifiedHistory);
    expect(restored.prospects[0].squareFootageMeasure.verifiedHistory).toHaveLength(2);
  });

  test('CSV V1 import still writes no square footage, ProjectType, or distance', () => {
    const preview = previewJacResearchCsv(EXAMPLE_JAC_RESEARCH_CSV, [], TODAY, new Date('2026-10-20T15:00:00.000Z'));
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const imported = selectImportableProspects(preview);
    expect(imported).toHaveLength(3);
    for (const row of imported) {
      expect(row.squareFootage).toBeUndefined();
      expect(row.distanceFromOffice).toBeUndefined();
      expect(row.squareFootageMeasure).toBeUndefined();
      expect(row.estimatorProjectTypeMeasure).toBeUndefined();
      expect(row.officeDistanceMeasure).toBeUndefined();
      expect(isManualProspect(row)).toBe(true);
    }
    expect(imported[0].researchProjectType).toBe('office');
    expect(resolvePricingInputs(imported[0]).estimatorProjectType).toBeUndefined();
  });

  test('Make Quote still carries no prices, seeds final cleaning, copies legacy sq ft and distance, and leaves ProjectType unset', () => {
    const prospect = applyLegacyWriteThrough(
      base({
        squareFootageMeasure: {
          preliminary: { value: 7500, source: 'listing' },
          verified: { value: 8000, source: 'site_visit', verifiedAt: '2026-10-16' },
        },
        officeDistanceMeasure: { verified: { value: 12, source: 'site_visit', verifiedAt: '2026-10-16' } },
        estimatorProjectTypeMeasure: {
          verified: { value: 'retail', source: 'site_visit', verifiedAt: '2026-10-16' },
        },
        researchProjectType: 'office',
      })
    );
    const handoff = buildDraftEstimateHandoff(prospect, 'final_cleaning', new Date('2026-10-15T15:00:00.000Z'));
    expect(handoff.squareFootage).toBe(8000);
    expect(handoff.distanceFromOffice).toBe(12);
    expect(JSON.stringify(handoff)).not.toMatch(/price|projectType|researchProjectType|verified/i);
    expect(formValuesFromHandoff(handoff)).toMatchObject({
      cleaningType: 'final',
      squareFootage: 8000,
      distanceFromOffice: 12,
    });
    expect(formValuesFromHandoff(handoff)).not.toHaveProperty('projectType');
  });

  test('estimator totals stay the same for a known restaurant final-clean fixture', () => {
    const form: FormData = {
      projectType: 'restaurant',
      cleaningType: 'final',
      squareFootage: 5000,
      hasVCT: false,
      vctSquareFootage: 0,
      distanceFromOffice: 20,
      gasPrice: 3.5,
      applyMarkup: true,
      stayingOvernight: false,
      numberOfNights: 1,
      numberOfCleaners: 3,
      urgencyLevel: 1,
      needsPressureWashing: false,
      pressureWashingServices: [],
      pressureWashingArea: 0,
      pressureWashingType: 'soft_wash',
      needsWindowCleaning: false,
      numberOfWindows: 0,
      numberOfLargeWindows: 0,
      numberOfHighAccessWindows: 0,
      windowCustomerType: 'commercial',
      windowServiceSides: 'interior_exterior',
      windowCondition: 'standard',
      numberOfDisplayCases: 0,
    };
    const first = calculateEstimate(form, SALES_TAX_RATE).totalPrice;
    const second = calculateEstimate(form, SALES_TAX_RATE).totalPrice;
    expect(first).toBe(second);
    expect(first).toBeGreaterThan(0);
  });

  test('legacy out-of-range square footage survives unrelated edits and stays ineligible for pricing', () => {
    for (const squareFootage of [1, 50, 99, 1_000_001, 2_000_000, 10_000_000]) {
      const stored = base({ squareFootage, internalNotes: 'original notes' });
      expect(isManualProspect(stored)).toBe(true);
      expect(resolvePricingInputs(stored).squareFootage).toBeUndefined();

      const draft = {
        ...draftFromProspect(stored),
        name: 'Updated contact name',
        internalNotes: 'updated notes',
      };
      const { fields, errors } = validateDraft(draft, TODAY, stored);
      expect(errors, String(squareFootage)).toEqual({});
      const edited = buildManualProspect(fields!, { id: stored.id, createdAt: stored.createdAt, updatedAt: stored.updatedAt });
      const merged = mergeEdit(stored, edited);
      expect(merged.squareFootage, String(squareFootage)).toBe(squareFootage);
      expect(merged.name).toBe('Updated contact name');
      expect(merged.internalNotes).toBe('updated notes');
      expect(resolvePricingInputs(merged).squareFootage).toBeUndefined();
    }
  });

  test('explicitly changing an out-of-range square footage requires a 100–1,000,000 integer', () => {
    const stored = base({ squareFootage: 50 });
    const draft = draftFromProspect(stored);
    expect(validateDraft({ ...draft, squareFootage: '60' }, TODAY, stored).errors.squareFootage).toMatch(/100/);
    expect(validateDraft({ ...draft, squareFootage: '99.5' }, TODAY, stored).fields).toBeUndefined();
    const accepted = validateDraft({ ...draft, squareFootage: '8000' }, TODAY, stored);
    expect(accepted.errors).toEqual({});
    expect(accepted.fields?.squareFootage).toBe(8000);
    expect(accepted.fields?.squareFootageMeasure?.preliminary?.value).toBe(8000);
    expect(resolvePricingInputs({ ...stored, ...accepted.fields }).squareFootage).toMatchObject({ value: 8000, tier: 'preliminary' });
  });

  test('clearing an unrelated field does not drop an out-of-range legacy square footage', () => {
    const stored = base({ squareFootage: 50, accessNotes: 'Lift needed' });
    const { fields, errors } = validateDraft({ ...draftFromProspect(stored), accessNotes: '' }, TODAY, stored);
    expect(errors).toEqual({});
    const merged = mergeEdit(
      stored,
      buildManualProspect(fields!, { id: stored.id, createdAt: stored.createdAt, updatedAt: stored.updatedAt })
    );
    expect(merged.squareFootage).toBe(50);
    expect(merged.accessNotes).toBeUndefined();
  });
});
