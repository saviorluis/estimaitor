/**
 * JAC Research CSV V1 — browser-only prospect import.
 * No geocoding, scraping, StarNet agents, or external lookups.
 */

import { US_STATES } from '@/lib/salesTax';
import {
  buildManualProspect,
  findDuplicateAddresses,
  isWebUrl,
  localIsoDate,
  normalizeStreet,
  type ManualProspectFields,
} from './manualProspectForm';
import { createManualProspectId } from './manualStore';
import {
  MANUAL_PROPERTY_TYPES,
  MANUAL_SOURCE_TYPES,
  PROSPECT_STATUSES,
  type AnyProspect,
  type ImportMeta,
  type ManualPropertyType,
  type ManualProspect,
  type ManualSourceType,
  type ProspectStatus,
} from './types';

export const JAC_RESEARCH_CSV_FORMAT = 'jac-research-csv-v1' as const;
export const JAC_RESEARCH_CSV_VERSION = 1;

/** Required columns for JAC Research CSV V1. */
export const JAC_RESEARCH_REQUIRED_COLUMNS = ['name', 'address'] as const;

/** Optional columns recognized by V1. Unknown columns are preserved, not dropped silently from preview. */
export const JAC_RESEARCH_OPTIONAL_COLUMNS = [
  'record_id',
  'property_id',
  'latitude',
  'longitude',
  'property_type',
  'project_type',
  'source',
  'source_url',
  'collected_at',
  'confidence',
  'status',
  'notes',
] as const;

export const JAC_RESEARCH_ALL_COLUMNS = [
  ...JAC_RESEARCH_REQUIRED_COLUMNS,
  ...JAC_RESEARCH_OPTIONAL_COLUMNS,
] as const;

export type JacResearchColumn = (typeof JAC_RESEARCH_ALL_COLUMNS)[number];

const REQUIRED_SET = new Set<string>(JAC_RESEARCH_REQUIRED_COLUMNS);
const KNOWN_SET = new Set<string>(JAC_RESEARCH_ALL_COLUMNS);
const STATE_CODES = new Set(US_STATES.map((s) => s.code));

const MAX_ID_LEN = 64;
const MAX_NAME = 120;
const MAX_NOTES = 2000;
const MAX_SOURCE = 500;
const MAX_PROJECT_TYPE = 120;
const MAX_ROWS = 2000;

export const EXAMPLE_JAC_RESEARCH_CSV = `name,address,record_id,property_id,latitude,longitude,property_type,project_type,source,source_url,collected_at,confidence,status,notes
Elm Street Lofts,"120 N Elm St, Greensboro, NC 27401",rec-0001,prop-elm-01,36.0726,-79.7920,commercial,office,drive_by,https://example.com/listing,2026-10-03,medium,researching,"Street-facing glass; alley access only"
Oak Lane Residence,"18 Oak Ln, High Point, NC 27265",rec-0002,,36.0012,-79.9901,residential,,site_visit,,2026-10-10,high,new,Prefer morning estimate
Market Street Shell,"455 Market St, Winston-Salem, NC 27101",rec-0003,prop-mkt-09,,,construction,retail,public_record,,2026-10-15,,ready_to_quote,"Post-construction shell; lift may be needed"
`;

/** RFC 4180-style CSV parse. Supports quotes, commas, and quoted newlines. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let i = 0;
  let inQuotes = false;
  const input = text.replace(/^\uFEFF/, '');

  while (i < input.length) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i += 1;
        continue;
      }
      field += ch;
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      i += 1;
      continue;
    }
    if (ch === ',') {
      row.push(field);
      field = '';
      i += 1;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      row.push(field);
      field = '';
      if (row.some((c) => c.trim() !== '') || rows.length === 0) rows.push(row);
      row = [];
      if (ch === '\r' && input[i + 1] === '\n') i += 2;
      else i += 1;
      continue;
    }
    field += ch;
    i += 1;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== '') || rows.length === 0) rows.push(row);
  return rows;
}

export interface ParsedAddress {
  line1: string;
  city: string;
  state: string;
  zip: string;
}

/**
 * Parses a single US-style address string into street / city / state / ZIP.
 * Accepts: `120 N Elm St, Greensboro, NC 27401` or `120 N Elm St, Greensboro, NC`.
 */
export function parseAddressString(raw: string): { ok: true; address: ParsedAddress } | { ok: false; error: string } {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (!cleaned) return { ok: false, error: 'Enter an address.' };

  const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length < 3) {
    return {
      ok: false,
      error: 'Use “street, city, ST ZIP” (for example: 120 N Elm St, Greensboro, NC 27401).',
    };
  }

  const street = parts[0];
  const city = parts.slice(1, -1).join(', ');
  const stateZip = parts[parts.length - 1];
  const match = stateZip.match(/^([A-Za-z]{2})(?:\s+(\d{5}(?:-\d{4})?))?$/);
  if (!match) {
    return {
      ok: false,
      error: 'The last part of the address must be a state code and optional ZIP (for example: NC 27401).',
    };
  }
  const state = match[1].toUpperCase();
  const zip = match[2] || '';
  if (!STATE_CODES.has(state)) return { ok: false, error: `Unrecognized state code “${state}”.` };
  if (!street || street.length < 3) return { ok: false, error: 'Enter a street address such as 120 N Elm St.' };
  if (!city || city.length < 2) return { ok: false, error: 'Enter the city.' };

  return { ok: true, address: { line1: street, city, state, zip } };
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

function parseCoord(value: string, kind: 'lat' | 'lng'): { ok: true; n: number } | { ok: false; error: string } {
  const cleaned = value.replace(/[, ]/g, '');
  if (!cleaned) return { ok: false, error: `Enter a ${kind === 'lat' ? 'latitude' : 'longitude'}, or leave both blank.` };
  if (!/^-?\d*\.?\d+$/.test(cleaned)) {
    return { ok: false, error: `Invalid ${kind === 'lat' ? 'latitude' : 'longitude'}.` };
  }
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return { ok: false, error: `Invalid ${kind === 'lat' ? 'latitude' : 'longitude'}.` };
  if (kind === 'lat' && (n < -90 || n > 90)) return { ok: false, error: 'Latitude must be between -90 and 90.' };
  if (kind === 'lng' && (n < -180 || n > 180)) return { ok: false, error: 'Longitude must be between -180 and 180.' };
  return { ok: true, n };
}

function normalizeHeader(h: string): string {
  return h.trim().toLowerCase().replace(/\s+/g, '_');
}

function validId(value: string): string | undefined {
  const t = value.trim();
  if (!t) return undefined;
  if (t.length > MAX_ID_LEN) return undefined;
  return t;
}

export type DuplicateKind = 'address' | 'record_id' | 'address_and_record_id';

export interface DuplicateFlag {
  kind: DuplicateKind;
  /** Existing stored prospect id, or another row’s preview key when the clash is inside this file. */
  againstId: string;
  label: string;
  match: 'same' | 'similar' | 'record_id';
}

export type PreviewRowStatus = 'accepted' | 'rejected' | 'duplicate';

export interface PreviewRow {
  /** 1-based data row number (header is row 1). */
  rowNumber: number;
  status: PreviewRowStatus;
  errors: string[];
  warnings: string[];
  duplicates: DuplicateFlag[];
  /** Raw cells for preview. */
  raw: Record<string, string>;
  /** Built only when the row can be imported (accepted or duplicate awaiting confirm-as-new). */
  prospect?: ManualProspect;
}

export interface CsvPreview {
  ok: true;
  format: typeof JAC_RESEARCH_CSV_FORMAT;
  version: typeof JAC_RESEARCH_CSV_VERSION;
  headers: string[];
  unknownHeaders: string[];
  missingRequiredHeaders: string[];
  rows: PreviewRow[];
  summary: { accepted: number; rejected: number; duplicates: number; total: number };
}

export type CsvPreviewResult = CsvPreview | { ok: false; error: string };

function mapSource(raw: string, sourceUrl: string): { type: ManualSourceType; url?: string; note?: string; sourceRaw?: string } {
  const t = raw.trim();
  const url = sourceUrl.trim();
  if (MANUAL_SOURCE_TYPES.includes(t as ManualSourceType)) {
    const type = t as ManualSourceType;
    if (url) return { type, url, note: undefined };
    return { type, note: 'Imported from JAC Research CSV V1' };
  }
  if (t && url) return { type: 'other', url, note: t.slice(0, MAX_SOURCE), sourceRaw: t };
  if (t) return { type: 'other', note: t.slice(0, MAX_SOURCE), sourceRaw: t };
  if (url) return { type: 'other', url, note: 'Imported from JAC Research CSV V1' };
  return { type: 'other', note: 'Imported from JAC Research CSV V1' };
}

function mapPropertyType(raw: string): { ok: true; value: ManualPropertyType; blankToUnclassified: boolean } | { ok: false; error: string } {
  const t = raw.trim().toLowerCase();
  if (!t) return { ok: true, value: 'unclassified', blankToUnclassified: true };
  if (MANUAL_PROPERTY_TYPES.includes(t as ManualPropertyType)) {
    return { ok: true, value: t as ManualPropertyType, blankToUnclassified: false };
  }
  return {
    ok: false,
    error: `property_type must be residential, commercial, construction, or unclassified (got “${raw.trim()}”). Blank means unclassified. This is not project_type or a cleaning type.`,
  };
}

function mapStatus(raw: string): { ok: true; value: ProspectStatus } | { ok: false; error: string } {
  const t = raw.trim().toLowerCase();
  if (!t) return { ok: true, value: 'new' };
  if (PROSPECT_STATUSES.includes(t as ProspectStatus)) return { ok: true, value: t as ProspectStatus };
  return { ok: false, error: `status must be one of: ${PROSPECT_STATUSES.join(', ')}.` };
}

function rowCells(headers: string[], cells: string[]): Record<string, string> {
  const raw: Record<string, string> = {};
  headers.forEach((h, idx) => {
    raw[h] = (cells[idx] ?? '').trim();
  });
  return raw;
}

function buildImportProspect(
  fields: ManualProspectFields,
  extras: {
    researchProjectType?: string;
    importMeta: ImportMeta;
    now: Date;
  }
): ManualProspect {
  const at = extras.now.toISOString();
  const base = buildManualProspect(fields, {
    id: createManualProspectId(extras.now),
    createdAt: at,
    updatedAt: at,
  });
  const prospect: ManualProspect = {
    ...base,
    dataOrigin: 'import',
    importMeta: extras.importMeta,
  };
  if (extras.researchProjectType) prospect.researchProjectType = extras.researchProjectType;
  return prospect;
}

/** Preview a JAC Research CSV V1 file. Nothing is written. */
export function previewJacResearchCsv(
  text: string,
  existing: AnyProspect[],
  today: string = localIsoDate(),
  now: Date = new Date()
): CsvPreviewResult {
  const table = parseCsv(text);
  if (table.length === 0) return { ok: false, error: 'The file is empty.' };

  const headerCells = table[0].map(normalizeHeader);
  if (headerCells.every((h) => !h)) return { ok: false, error: 'The header row is missing.' };

  const seen = new Set<string>();
  for (const h of headerCells) {
    if (!h) continue;
    if (seen.has(h)) return { ok: false, error: `Duplicate column “${h}” in the header.` };
    seen.add(h);
  }

  const missingRequiredHeaders = JAC_RESEARCH_REQUIRED_COLUMNS.filter((c) => !seen.has(c));
  if (missingRequiredHeaders.length > 0) {
    return {
      ok: false,
      error: `Missing required column(s): ${missingRequiredHeaders.join(', ')}. Download the example template for JAC Research CSV V1.`,
    };
  }

  const unknownHeaders = headerCells.filter((h) => h && !KNOWN_SET.has(h));
  const dataRows = table.slice(1);
  if (dataRows.length === 0) return { ok: false, error: 'The file has a header but no data rows.' };
  if (dataRows.length > MAX_ROWS) {
    return { ok: false, error: `This file has more than ${MAX_ROWS} rows. Split it before importing into browser storage.` };
  }

  const existingManual = existing.filter((p): p is ManualProspect => p.kind === 'manual');
  const existingRecordIds = new Map<string, ManualProspect>();
  for (const p of existingManual) {
    const rid = p.importMeta?.recordId;
    if (rid) existingRecordIds.set(rid, p);
  }

  const fileRecordIds = new Map<string, number>();
  const previewRows: PreviewRow[] = [];
  const acceptedForDup: ManualProspect[] = [];

  dataRows.forEach((cells, index) => {
    const rowNumber = index + 2;
    const raw = rowCells(headerCells, cells);
    const errors: string[] = [];
    const warnings: string[] = [];
    const duplicates: DuplicateFlag[] = [];

    const name = (raw.name || '').trim();
    const addressRaw = (raw.address || '').trim();
    if (!name) errors.push('name is required.');
    else if (name.length > MAX_NAME) errors.push(`name must be ${MAX_NAME} characters or fewer.`);

    if (!addressRaw) errors.push('address is required.');

    let address: ParsedAddress | undefined;
    if (addressRaw) {
      const parsed = parseAddressString(addressRaw);
      if (!parsed.ok) errors.push(parsed.error);
      else {
        address = parsed.address;
        if (!address.zip) warnings.push('No ZIP code in the address; saved with a blank ZIP.');
      }
    }

    const latRaw = (raw.latitude || '').trim();
    const lngRaw = (raw.longitude || '').trim();
    let coordinates: ManualProspectFields['coordinates'];
    if (latRaw || lngRaw) {
      if (!latRaw || !lngRaw) {
        errors.push('Give both latitude and longitude, or leave both blank.');
      } else {
        const lat = parseCoord(latRaw, 'lat');
        const lng = parseCoord(lngRaw, 'lng');
        if (!lat.ok) errors.push(lat.error);
        if (!lng.ok) errors.push(lng.error);
        if (lat.ok && lng.ok) coordinates = { lat: lat.n, lng: lng.n };
      }
    }

    const propertyMapped = mapPropertyType(raw.property_type || '');
    if (!propertyMapped.ok) errors.push(propertyMapped.error);
    else if (propertyMapped.blankToUnclassified) {
      warnings.push('property_type was blank; stored as unclassified (not commercial, not a cleaning type or project_type).');
    }

    const statusMapped = mapStatus(raw.status || '');
    if (!statusMapped.ok) errors.push(statusMapped.error);

    const collected = (raw.collected_at || '').trim();
    let researchedAt = today;
    if (collected) {
      if (!isRealDate(collected)) errors.push('collected_at must be YYYY-MM-DD.');
      else if (collected > today) errors.push('collected_at cannot be in the future.');
      else researchedAt = collected;
    }

    const sourceUrl = (raw.source_url || '').trim();
    if (sourceUrl && !isWebUrl(sourceUrl)) {
      errors.push('source_url must be a full http:// or https:// web address.');
    }

    const sourceMapped = mapSource(raw.source || '', sourceUrl);
    const notes = (raw.notes || '').trim();
    if (notes.length > MAX_NOTES) errors.push(`notes must be ${MAX_NOTES} characters or fewer.`);

    const projectType = (raw.project_type || '').trim();
    if (projectType.length > MAX_PROJECT_TYPE) {
      errors.push(`project_type must be ${MAX_PROJECT_TYPE} characters or fewer.`);
    }

    const recordIdCell = (raw.record_id || '').trim();
    const propertyIdCell = (raw.property_id || '').trim();
    let recordId: string | undefined;
    let propertyId: string | undefined;
    if (recordIdCell) {
      recordId = validId(recordIdCell);
      if (!recordId) errors.push(`record_id must be ${MAX_ID_LEN} characters or fewer.`);
    }
    if (propertyIdCell) {
      propertyId = validId(propertyIdCell);
      if (!propertyId) errors.push(`property_id must be ${MAX_ID_LEN} characters or fewer.`);
    }

    const confidenceRaw = (raw.confidence || '').trim() || undefined;
    // confidence is research confidence — never treated as window-count confidence or cleaning type.

    const unknownFields: Record<string, string> = {};
    for (const h of unknownHeaders) {
      const v = (raw[h] || '').trim();
      if (v) unknownFields[h] = v;
    }

    // Duplicate checks — flag only; never overwrite.
    if (recordId) {
      const priorFile = fileRecordIds.get(recordId);
      if (priorFile !== undefined) {
        duplicates.push({
          kind: 'record_id',
          againstId: `row-${priorFile}`,
          label: `Same record_id as row ${priorFile} in this file`,
          match: 'record_id',
        });
      } else {
        fileRecordIds.set(recordId, rowNumber);
      }
      const existingHit = existingRecordIds.get(recordId);
      if (existingHit) {
        duplicates.push({
          kind: 'record_id',
          againstId: existingHit.id,
          label: `Same record_id as existing “${existingHit.name || existingHit.address.line1}”`,
          match: 'record_id',
        });
      }
    }

    if (address) {
      const against = [...existing, ...acceptedForDup];
      const addrHits = findDuplicateAddresses(address, against);
      for (const hit of addrHits) {
        const labelName =
          hit.prospect.kind === 'manual'
            ? hit.prospect.name || hit.prospect.address.line1
            : hit.prospect.name;
        duplicates.push({
          kind: 'address',
          againstId: hit.prospect.id,
          label: `${hit.match === 'same' ? 'Same' : 'Similar'} address as “${labelName}”`,
          match: hit.match,
        });
      }
    }

    // property_id alone is evidence of a possible link, not proof of sameness — warn only.
    if (propertyId) {
      const linked = existingManual.filter((p) => p.importMeta?.propertyId === propertyId);
      for (const p of linked) {
        warnings.push(
          `Same property_id as existing “${p.name || p.address.line1}” — not treated as the same record without matching address or record_id.`
        );
      }
    }

    if (errors.length > 0) {
      previewRows.push({ rowNumber, status: 'rejected', errors, warnings, duplicates, raw });
      return;
    }

    const importMeta: ImportMeta = { format: JAC_RESEARCH_CSV_FORMAT };
    if (recordId) importMeta.recordId = recordId;
    if (propertyId) importMeta.propertyId = propertyId;
    if (sourceMapped.sourceRaw) importMeta.sourceRaw = sourceMapped.sourceRaw;
    if (confidenceRaw) importMeta.confidenceRaw = confidenceRaw;
    if (Object.keys(unknownFields).length > 0) importMeta.unknownFields = unknownFields;

    const fields: ManualProspectFields = {
      name,
      propertyType: propertyMapped.ok ? propertyMapped.value : 'unclassified',
      address: address!,
      coordinates,
      source: {
        type: sourceMapped.type,
        ...(sourceMapped.url ? { url: sourceMapped.url } : {}),
        ...(sourceMapped.note ? { note: sourceMapped.note } : {}),
      },
      researchedAt,
      status: statusMapped.ok ? statusMapped.value : 'new',
      internalNotes: notes || undefined,
      referenceUrls: [],
    };

    // Slightly stagger ids within the same millisecond batch.
    const stamp = new Date(now.getTime() + index);
    const prospect = buildImportProspect(fields, {
      researchProjectType: projectType || undefined,
      importMeta,
      now: stamp,
    });

    const status: PreviewRowStatus = duplicates.length > 0 ? 'duplicate' : 'accepted';
    previewRows.push({
      rowNumber,
      status,
      errors,
      warnings,
      duplicates,
      raw,
      prospect,
    });
    // Only non-rejected rows participate in in-file address duplicate detection for later rows.
    acceptedForDup.push(prospect);
  });

  const summary = {
    accepted: previewRows.filter((r) => r.status === 'accepted').length,
    rejected: previewRows.filter((r) => r.status === 'rejected').length,
    duplicates: previewRows.filter((r) => r.status === 'duplicate').length,
    total: previewRows.length,
  };

  return {
    ok: true,
    format: JAC_RESEARCH_CSV_FORMAT,
    version: JAC_RESEARCH_CSV_VERSION,
    headers: headerCells,
    unknownHeaders,
    missingRequiredHeaders: [],
    rows: previewRows,
    summary,
  };
}

/**
 * Rows the user chose to keep. Duplicates are included only when explicitly selected.
 * Rejected rows are never imported. Existing records are never overwritten.
 */
export function selectImportableProspects(
  preview: CsvPreview,
  options: { includeDuplicateRowNumbers: number[] } = { includeDuplicateRowNumbers: [] }
): ManualProspect[] {
  const include = new Set(options.includeDuplicateRowNumbers);
  return preview.rows
    .filter((r) => r.prospect && (r.status === 'accepted' || (r.status === 'duplicate' && include.has(r.rowNumber))))
    .map((r) => r.prospect!);
}

export function downloadExampleJacResearchCsv(): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([EXAMPLE_JAC_RESEARCH_CSV], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'jac-research-csv-v1-example.csv';
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Exported for tests: street normalization used when comparing in-file duplicates. */
export { normalizeStreet };
