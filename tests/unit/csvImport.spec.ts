import { test, expect } from '@playwright/test';
import {
  EXAMPLE_JAC_RESEARCH_CSV,
  parseAddressString,
  parseCsv,
  previewJacResearchCsv,
  selectImportableProspects,
} from '../../src/lib/prospects/csvImport';
import { buildManualProspect, emptyDraft, localIsoDate, validateDraft } from '../../src/lib/prospects/manualProspectForm';
import {
  MANUAL_PROSPECTS_STORAGE_KEY,
  isManualProspect,
  readManualProspects,
  writeManualProspects,
} from '../../src/lib/prospects/manualStore';
import { mergeEdit } from '../../src/lib/prospects/manualUpdates';
import type { ManualProspect } from '../../src/lib/prospects/types';

const TODAY = '2026-10-20';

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

function manualFixture(overrides: Partial<ManualProspect> = {}): ManualProspect {
  const draft = {
    ...emptyDraft(TODAY),
    name: 'Existing Lofts',
    street: '120 N Elm St',
    city: 'Greensboro',
    state: 'NC',
    zip: '27401',
    propertyType: 'commercial' as const,
    sourceType: 'drive_by' as const,
    sourceNote: 'Already saved',
  };
  const { fields } = validateDraft(draft, TODAY);
  if (!fields) throw new Error('fixture invalid');
  return {
    ...buildManualProspect(fields, {
      id: 'mp-existing',
      createdAt: '2026-10-01T12:00:00.000Z',
      updatedAt: '2026-10-01T12:00:00.000Z',
    }),
    ...overrides,
  };
}

test.describe('JAC Research CSV V1 parse', () => {
  test('parses quoted commas and quoted newlines', () => {
    const rows = parseCsv('name,address,notes\n"Lofts","120 N Elm St, Greensboro, NC 27401","Line1\nLine2"\n');
    expect(rows).toHaveLength(2);
    expect(rows[1][0]).toBe('Lofts');
    expect(rows[1][1]).toBe('120 N Elm St, Greensboro, NC 27401');
    expect(rows[1][2]).toBe('Line1\nLine2');
  });

  test('parses a US address string into street/city/state/zip', () => {
    const parsed = parseAddressString('120 N Elm St, Greensboro, NC 27401');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.address).toEqual({ line1: '120 N Elm St', city: 'Greensboro', state: 'NC', zip: '27401' });
  });

  test('rejects an address that cannot be split safely', () => {
    const parsed = parseAddressString('just a street with no city');
    expect(parsed.ok).toBe(false);
  });
});

test.describe('JAC Research CSV V1 preview and mapping', () => {
  test('example template previews with accepted rows and import provenance', () => {
    const preview = previewJacResearchCsv(EXAMPLE_JAC_RESEARCH_CSV, [], TODAY, new Date('2026-10-20T15:00:00.000Z'));
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.format).toBe('jac-research-csv-v1');
    expect(preview.summary.accepted).toBe(3);
    expect(preview.summary.rejected).toBe(0);
    const first = preview.rows[0];
    expect(first.status).toBe('accepted');
    expect(first.prospect?.dataOrigin).toBe('import');
    expect(first.prospect?.importMeta?.format).toBe('jac-research-csv-v1');
    expect(first.prospect?.importMeta?.recordId).toBe('rec-0001');
    expect(first.prospect?.importMeta?.propertyId).toBe('prop-elm-01');
    expect(first.prospect?.researchProjectType).toBe('office');
    expect(first.prospect?.propertyType).toBe('commercial');
    expect(first.prospect?.importMeta?.confidenceRaw).toBe('medium');
    expect(first.prospect?.countConfidence).toBeUndefined();
    expect(first.prospect?.address.line1).toBe('120 N Elm St');
    expect(first.prospect?.coordinates).toEqual({ lat: 36.0726, lng: -79.792 });
  });

  test('rejects missing required name/address and invalid coords/dates', () => {
    const csv = `name,address,latitude,longitude,collected_at
,120 N Elm St Greensboro NC,,,-
Bad Coords,"120 N Elm St, Greensboro, NC 27401",999,1,2026-10-01
Future,"120 N Elm St, Greensboro, NC 27401",,,2099-01-01
`;
    const preview = previewJacResearchCsv(csv, [], TODAY);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.summary.rejected).toBe(3);
    expect(preview.rows[0].errors.join(' ')).toMatch(/name/i);
    expect(preview.rows[1].errors.join(' ')).toMatch(/Latitude|latitude/);
    expect(preview.rows[2].errors.join(' ')).toMatch(/future/i);
  });

  test('rejects file without required headers', () => {
    const result = previewJacResearchCsv('foo,bar\n1,2\n', []);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/name/);
  });

  test('preserves unknown optional columns on importMeta', () => {
    const csv = `name,address,custom_tag
Tagged,"18 Oak Ln, High Point, NC 27265",alpha
`;
    const preview = previewJacResearchCsv(csv, [], TODAY);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.unknownHeaders).toContain('custom_tag');
    expect(preview.rows[0].prospect?.importMeta?.unknownFields?.custom_tag).toBe('alpha');
  });

  test('does not confuse property_type with project_type', () => {
    const csv = `name,address,property_type,project_type
Shell,"455 Market St, Winston-Salem, NC 27101",construction,retail
`;
    const preview = previewJacResearchCsv(csv, [], TODAY);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const p = preview.rows[0].prospect!;
    expect(p.propertyType).toBe('construction');
    expect(p.researchProjectType).toBe('retail');
  });

  test('flags address and record_id duplicates without overwriting', () => {
    const existing = manualFixture({
      importMeta: { format: 'jac-research-csv-v1', recordId: 'rec-0001' },
      dataOrigin: 'import',
    });
    const csv = `name,address,record_id
Elm Again,"120 N Elm St, Greensboro, NC 27401",rec-0001
Other,"999 Other St, Greensboro, NC 27401",rec-0001
`;
    const preview = previewJacResearchCsv(csv, [existing], TODAY);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.rows[0].status).toBe('duplicate');
    expect(preview.rows[0].duplicates.some((d) => d.kind === 'address' || d.kind === 'record_id')).toBe(true);
    expect(preview.rows[1].status).toBe('duplicate');
    const onlyAccepted = selectImportableProspects(preview);
    expect(onlyAccepted).toHaveLength(0);
    const withDup = selectImportableProspects(preview, { includeDuplicateRowNumbers: [2] });
    expect(withDup).toHaveLength(1);
    expect(withDup[0].id).not.toBe(existing.id);
  });

  test('blank property_type becomes unclassified with a warning; never commercial', () => {
    const csv = `name,address,property_type,source,status,notes
Bare,"18 Oak Ln, High Point, NC 27265",,,,
`;
    const preview = previewJacResearchCsv(csv, [], TODAY);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.rows[0].status).toBe('accepted');
    expect(preview.rows[0].prospect?.propertyType).toBe('unclassified');
    expect(preview.rows[0].warnings.join(' ')).toMatch(/unclassified/);
    expect(preview.rows[0].prospect?.status).toBe('new');
  });

  test('explicit unclassified is preserved; invalid property_type is rejected', () => {
    const csv = `name,address,property_type
Known blank type,"18 Oak Ln, High Point, NC 27265",unclassified
Bad type,"19 Oak Ln, High Point, NC 27265",warehouse
Kept,"20 Oak Ln, High Point, NC 27265",residential
`;
    const preview = previewJacResearchCsv(csv, [], TODAY);
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    expect(preview.rows[0].status).toBe('accepted');
    expect(preview.rows[0].prospect?.propertyType).toBe('unclassified');
    expect(preview.rows[1].status).toBe('rejected');
    expect(preview.rows[1].errors.join(' ')).toMatch(/property_type/);
    expect(preview.rows[2].prospect?.propertyType).toBe('residential');
  });
});

test.describe('Import origin storage', () => {
  test('manualStore accepts dataOrigin import and round-trips', () => {
    const preview = previewJacResearchCsv(EXAMPLE_JAC_RESEARCH_CSV, [], TODAY, new Date('2026-10-20T15:00:00.000Z'));
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const imported = selectImportableProspects(preview);
    expect(imported.every(isManualProspect)).toBe(true);
    const storage = new MemoryStorage();
    expect(writeManualProspects(storage, imported).ok).toBe(true);
    const read = readManualProspects(storage);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.prospects).toHaveLength(3);
    expect(read.prospects[0].dataOrigin).toBe('import');
    expect(storage.getItem(MANUAL_PROSPECTS_STORAGE_KEY)).toContain('jac-research-csv-v1');
  });

  test('editing an imported prospect preserves import provenance', () => {
    const preview = previewJacResearchCsv(EXAMPLE_JAC_RESEARCH_CSV, [], TODAY, new Date('2026-10-20T15:00:00.000Z'));
    expect(preview.ok).toBe(true);
    if (!preview.ok) return;
    const stored = selectImportableProspects(preview)[0];
    const draft = {
      ...emptyDraft(localIsoDate()),
      name: 'Renamed Lofts',
      street: stored.address.line1,
      city: stored.address.city,
      state: stored.address.state,
      zip: stored.address.zip,
      propertyType: stored.propertyType,
      sourceType: stored.source.type,
      sourceNote: stored.source.note || 'note',
      sourceUrl: stored.source.url || '',
      status: stored.status,
      researchedAt: stored.researchedAt,
      internalNotes: 'edited',
    };
    const { fields } = validateDraft(draft, TODAY);
    expect(fields).toBeTruthy();
    const edited = buildManualProspect(fields!, {
      id: stored.id,
      createdAt: stored.createdAt,
      updatedAt: '2026-10-21T12:00:00.000Z',
    });
    const merged = mergeEdit(stored, edited);
    expect(merged.dataOrigin).toBe('import');
    expect(merged.importMeta?.recordId).toBe('rec-0001');
    expect(merged.researchProjectType).toBe('office');
    expect(merged.name).toBe('Renamed Lofts');
    expect(isManualProspect(merged)).toBe(true);
  });
});
