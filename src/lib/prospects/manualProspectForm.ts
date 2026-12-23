import { US_STATES } from '@/lib/salesTax';
import type { ProjectType } from '@/lib/types';
import {
  applyLegacyWriteThrough,
  compactDualMeasurement,
  isEstimatorProjectType,
  isOfficeDistanceInRange,
  isOutOfRangeLegacySquareFootage,
  isSquareFootageInRange,
  measurementConfidence,
  measurementSource,
  SQUARE_FOOTAGE_RANGE,
  OFFICE_DISTANCE_RANGE,
} from './measurements';
import {
  CLEANING_OPPORTUNITY_KINDS,
  COUNT_CONFIDENCES,
  ESTIMATOR_PROJECT_TYPES,
  MANUAL_PROPERTY_TYPES,
  MANUAL_SOURCE_TYPES,
  PROSPECT_STATUSES,
  type AnyProspect,
  type CleaningOpportunityKind,
  type CountConfidence,
  type DualMeasurement,
  type ManualPropertyType,
  type ManualProspect,
  type ManualSourceType,
  type MeasurementConfidence,
  type MeasurementSourceKind,
  type PricingMeasurement,
  type ProspectStatus,
  type VerifiedHistoryEntry,
  type VerifiedMeasurement,
} from './types';

/** Everything the form edits, as the strings the inputs hold. */
export interface ProspectDraft {
  name: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  propertyType: ManualPropertyType | '';
  /** Primary Cleaning Opportunity only; blank means unset. */
  cleaningOpportunity: CleaningOpportunityKind | '';
  windowCount: string;
  countConfidence: CountConfidence | '';
  sourceType: ManualSourceType | '';
  sourceUrl: string;
  sourceNote: string;
  researchedAt: string;
  status: ProspectStatus;
  internalNotes: string;
  lat: string;
  lng: string;
  stories: string;
  squareFootage: string;
  squareFootageSource: MeasurementSourceKind | '';
  squareFootageConfidence: MeasurementConfidence | '';
  squareFootageNote: string;
  squareFootageVerified?: VerifiedMeasurement<number>;
  squareFootageHistory?: VerifiedHistoryEntry<number>[];
  estimatorProjectType: ProjectType | '';
  estimatorProjectTypeSource: MeasurementSourceKind | '';
  estimatorProjectTypeConfidence: MeasurementConfidence | '';
  estimatorProjectTypeNote: string;
  estimatorProjectTypeVerified?: VerifiedMeasurement<ProjectType>;
  estimatorProjectTypeHistory?: VerifiedHistoryEntry<ProjectType>[];
  distanceFromOffice: string;
  officeDistanceSource: MeasurementSourceKind | '';
  officeDistanceConfidence: MeasurementConfidence | '';
  officeDistanceNote: string;
  officeDistanceVerified?: VerifiedMeasurement<number>;
  officeDistanceHistory?: VerifiedHistoryEntry<number>[];
  accessNotes: string;
  exteriorScope: string;
  interiorScope: string;
  priceLow: string;
  priceHigh: string;
  referenceUrls: string;
  followUpAt: string;
}

export type DraftField = Exclude<
  keyof ProspectDraft,
  | 'squareFootageVerified'
  | 'squareFootageHistory'
  | 'estimatorProjectTypeVerified'
  | 'estimatorProjectTypeHistory'
  | 'officeDistanceVerified'
  | 'officeDistanceHistory'
>;
export type DraftErrors = Partial<Record<DraftField, string>>;
export type ManualProspectFields = Omit<ManualProspect, 'kind' | 'id' | 'dataOrigin' | 'createdAt' | 'updatedAt'>;

export const LIMITS = {
  name: 120,
  street: 120,
  city: 60,
  shortNote: 500,
  longNote: 2000,
  referenceUrls: 10,
  windowCount: 100_000,
  stories: 200,
  squareFootage: SQUARE_FOOTAGE_RANGE.max,
  distanceFromOffice: OFFICE_DISTANCE_RANGE.max,
  price: 10_000_000,
};

export const localIsoDate = (date: Date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

export function emptyDraft(today: string = localIsoDate()): ProspectDraft {
  return {
    name: '',
    street: '',
    city: '',
    state: 'NC',
    zip: '',
    propertyType: '',
    cleaningOpportunity: '',
    windowCount: '',
    countConfidence: '',
    sourceType: '',
    sourceUrl: '',
    sourceNote: '',
    researchedAt: today,
    status: 'new',
    internalNotes: '',
    lat: '',
    lng: '',
    stories: '',
    squareFootage: '',
    squareFootageSource: '',
    squareFootageConfidence: '',
    squareFootageNote: '',
    estimatorProjectType: '',
    estimatorProjectTypeSource: '',
    estimatorProjectTypeConfidence: '',
    estimatorProjectTypeNote: '',
    distanceFromOffice: '',
    officeDistanceSource: '',
    officeDistanceConfidence: '',
    officeDistanceNote: '',
    accessNotes: '',
    exteriorScope: '',
    interiorScope: '',
    priceLow: '',
    priceHigh: '',
    referenceUrls: '',
    followUpAt: '',
  };
}

const str = (n: number | undefined) => (n === undefined ? '' : String(n));

function preliminaryValue<T>(measure: DualMeasurement<T> | undefined, legacy?: T): T | undefined {
  if (measure?.preliminary) return measure.preliminary.value;
  if (!measure && legacy !== undefined) return legacy;
  return undefined;
}

function preliminarySource<T>(measure: DualMeasurement<T> | undefined, hasLegacy: boolean): MeasurementSourceKind | '' {
  if (measure?.preliminary) return measure.preliminary.source;
  if (!measure && hasLegacy) return 'legacy_unspecified';
  return '';
}

export function draftFromProspect(p: ManualProspect): ProspectDraft {
  const sqPreliminary = preliminaryValue(p.squareFootageMeasure, p.squareFootage);
  const typePreliminary = preliminaryValue(p.estimatorProjectTypeMeasure);
  const distancePreliminary = preliminaryValue(p.officeDistanceMeasure, p.distanceFromOffice);
  return {
    name: p.name || '',
    street: p.address.line1,
    city: p.address.city,
    state: p.address.state,
    zip: p.address.zip,
    propertyType: p.propertyType,
    cleaningOpportunity: p.cleaningOpportunities?.primary || '',
    windowCount: str(p.windowCount),
    countConfidence: p.countConfidence || '',
    sourceType: p.source.type,
    sourceUrl: p.source.url || '',
    sourceNote: p.source.note || '',
    researchedAt: p.researchedAt,
    status: p.status,
    internalNotes: p.internalNotes || '',
    lat: str(p.coordinates?.lat),
    lng: str(p.coordinates?.lng),
    stories: str(p.stories),
    squareFootage: str(sqPreliminary),
    squareFootageSource: preliminarySource(p.squareFootageMeasure, p.squareFootage !== undefined),
    squareFootageConfidence: p.squareFootageMeasure?.preliminary?.confidence || '',
    squareFootageNote: p.squareFootageMeasure?.preliminary?.note || '',
    squareFootageVerified: p.squareFootageMeasure?.verified,
    squareFootageHistory: p.squareFootageMeasure?.verifiedHistory,
    estimatorProjectType: typePreliminary || '',
    estimatorProjectTypeSource: preliminarySource(p.estimatorProjectTypeMeasure, false),
    estimatorProjectTypeConfidence: p.estimatorProjectTypeMeasure?.preliminary?.confidence || '',
    estimatorProjectTypeNote: p.estimatorProjectTypeMeasure?.preliminary?.note || '',
    estimatorProjectTypeVerified: p.estimatorProjectTypeMeasure?.verified,
    estimatorProjectTypeHistory: p.estimatorProjectTypeMeasure?.verifiedHistory,
    distanceFromOffice: str(distancePreliminary),
    officeDistanceSource: preliminarySource(p.officeDistanceMeasure, p.distanceFromOffice !== undefined),
    officeDistanceConfidence: p.officeDistanceMeasure?.preliminary?.confidence || '',
    officeDistanceNote: p.officeDistanceMeasure?.preliminary?.note || '',
    officeDistanceVerified: p.officeDistanceMeasure?.verified,
    officeDistanceHistory: p.officeDistanceMeasure?.verifiedHistory,
    accessNotes: p.accessNotes || '',
    exteriorScope: p.exteriorScope || '',
    interiorScope: p.interiorScope || '',
    priceLow: str(p.preliminaryPrice?.low),
    priceHigh: str(p.preliminaryPrice?.high),
    referenceUrls: p.referenceUrls.join('\n'),
    followUpAt: p.followUpAt || '',
  };
}

const STATE_CODES = new Set(US_STATES.map((s) => s.code));
const ZIP_PATTERN = /^\d{5}(-\d{4})?$/;
const CITY_PATTERN = /^[A-Za-z][A-Za-z .'-]*$/;
const HOUSE_NUMBER_PATTERN = /^\d+[A-Za-z]?(-\d+)?\s+\S/;

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
}

/** Only plain web links are accepted, so a stored link can never run script when clicked. */
export function isWebUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

function parseNumber(value: string, { integer }: { integer: boolean }): number | null {
  const cleaned = value.replace(/[,$\s]/g, '');
  if (!cleaned || !/^-?\d*\.?\d+$/.test(cleaned)) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n))) return null;
  return n;
}

export const splitReferenceUrls = (value: string) =>
  value
    .split(/\n+/)
    .map((u) => u.trim())
    .filter(Boolean);

export interface ValidationResult {
  errors: DraftErrors;
  /** Non-blocking advice, such as a street with no house number. */
  warnings: DraftErrors;
  fields?: ManualProspectFields;
}

export function validateDraft(
  draft: ProspectDraft,
  today: string = localIsoDate(),
  previous?: ManualProspect | null
): ValidationResult {
  const errors: DraftErrors = {};
  const warnings: DraftErrors = {};
  const t = (v: string) => v.trim();

  const name = t(draft.name);
  if (name.length > LIMITS.name) errors.name = `Keep the property name under ${LIMITS.name} characters.`;

  const street = t(draft.street).replace(/\s+/g, ' ');
  if (!street) errors.street = 'Enter the street address.';
  else if (street.length < 3 || !/[A-Za-z]/.test(street)) errors.street = 'Enter a street address such as 123 Main St.';
  else if (street.length > LIMITS.street) errors.street = `Keep the street under ${LIMITS.street} characters.`;
  else if (!HOUSE_NUMBER_PATTERN.test(street)) warnings.street = 'No street number. Add one if the property has it.';

  const city = t(draft.city).replace(/\s+/g, ' ');
  if (!city) errors.city = 'Enter the city.';
  else if (city.length < 2 || city.length > LIMITS.city || !CITY_PATTERN.test(city)) errors.city = 'Enter a city name using letters only.';

  if (!STATE_CODES.has(draft.state)) errors.state = 'Choose a state.';

  const zip = t(draft.zip);
  if (!zip) errors.zip = 'Enter the ZIP code.';
  else if (!ZIP_PATTERN.test(zip)) errors.zip = 'Enter a 5-digit ZIP code, such as 27401 or 27401-1234.';

  if (!MANUAL_PROPERTY_TYPES.includes(draft.propertyType as ManualPropertyType)) {
    errors.propertyType = 'Choose a property type (or Unclassified if not known yet).';
  }

  let cleaningOpportunities: ManualProspectFields['cleaningOpportunities'];
  if (draft.cleaningOpportunity) {
    if (!CLEANING_OPPORTUNITY_KINDS.includes(draft.cleaningOpportunity as CleaningOpportunityKind)) {
      errors.cleaningOpportunity = 'Choose a Cleaning Opportunity, or leave blank.';
    } else {
      cleaningOpportunities = { primary: draft.cleaningOpportunity as CleaningOpportunityKind };
    }
  }

  // Window count is optional, but a count without a confidence would read as more certain than it is.
  let windowCount: number | undefined;
  let countConfidence: CountConfidence | undefined;
  if (t(draft.windowCount)) {
    const n = parseNumber(draft.windowCount, { integer: true });
    if (n === null || n < 0 || n > LIMITS.windowCount) errors.windowCount = 'Enter a whole number of windows, 0 or more.';
    else windowCount = n;
    if (COUNT_CONFIDENCES.includes(draft.countConfidence as CountConfidence)) countConfidence = draft.countConfidence as CountConfidence;
    else errors.countConfidence = 'Choose a confidence for the window count.';
  }

  if (!MANUAL_SOURCE_TYPES.includes(draft.sourceType as ManualSourceType)) errors.sourceType = 'Choose where this information came from.';
  const sourceUrl = t(draft.sourceUrl);
  const sourceNote = t(draft.sourceNote);
  if (sourceUrl && !isWebUrl(sourceUrl)) errors.sourceUrl = 'Enter a full web address starting with https://';
  if (!sourceUrl && !sourceNote) errors.sourceNote = 'Add a source link or a short source note.';
  if (sourceNote.length > LIMITS.shortNote) errors.sourceNote = `Keep the source note under ${LIMITS.shortNote} characters.`;

  if (!isRealDate(draft.researchedAt)) errors.researchedAt = 'Enter the date you researched or entered this prospect.';
  else if (draft.researchedAt > today) errors.researchedAt = 'The research date cannot be in the future.';

  if (!PROSPECT_STATUSES.includes(draft.status)) errors.status = 'Choose a status.';

  const internalNotes = t(draft.internalNotes);
  if (internalNotes.length > LIMITS.longNote) errors.internalNotes = `Keep notes under ${LIMITS.longNote} characters.`;

  let coordinates: ManualProspectFields['coordinates'];
  if (t(draft.lat) || t(draft.lng)) {
    const lat = parseNumber(draft.lat, { integer: false });
    const lng = parseNumber(draft.lng, { integer: false });
    if (lat === null || lat < -90 || lat > 90) errors.lat = 'Enter a latitude between -90 and 90, or leave both blank.';
    if (lng === null || lng < -180 || lng > 180) errors.lng = 'Enter a longitude between -180 and 180, or leave both blank.';
    if (lat !== null && lng !== null && !errors.lat && !errors.lng) coordinates = { lat, lng };
  }

  const optionalInt = (field: 'stories', max: number, message: string) => {
    if (!t(draft[field])) return undefined;
    const n = parseNumber(draft[field], { integer: true });
    if (n === null || n < 1 || n > max) {
      errors[field] = message;
      return undefined;
    }
    return n;
  };
  const stories = optionalInt('stories', LIMITS.stories, 'Enter a whole number of stories, 1 or more.');

  const preservedLegacySquareFootage = preservedOutOfRangeSquareFootage(draft, previous);
  const squareFootageMeasure = parseNumberMeasure(draft, errors, {
    valueField: 'squareFootage',
    sourceField: 'squareFootageSource',
    confidenceField: 'squareFootageConfidence',
    noteField: 'squareFootageNote',
    verified: draft.squareFootageVerified,
    history: draft.squareFootageHistory,
    integer: true,
    inRange: isSquareFootageInRange,
    rangeMessage: `Enter square footage as a whole number from ${SQUARE_FOOTAGE_RANGE.min.toLocaleString()} to ${SQUARE_FOOTAGE_RANGE.max.toLocaleString()}.`,
    allowUnchangedOutOfRange: preservedLegacySquareFootage !== undefined,
  });
  const estimatorProjectTypeMeasure = parseProjectTypeMeasure(draft, errors);
  const officeDistanceMeasure = parseNumberMeasure(draft, errors, {
    valueField: 'distanceFromOffice',
    sourceField: 'officeDistanceSource',
    confidenceField: 'officeDistanceConfidence',
    noteField: 'officeDistanceNote',
    verified: draft.officeDistanceVerified,
    history: draft.officeDistanceHistory,
    integer: false,
    inRange: isOfficeDistanceInRange,
    rangeMessage: `Enter distance from the office in miles, from ${OFFICE_DISTANCE_RANGE.min} to ${OFFICE_DISTANCE_RANGE.max}.`,
  });

  let preliminaryPrice: ManualProspectFields['preliminaryPrice'];
  if (t(draft.priceLow) || t(draft.priceHigh)) {
    const low = parseNumber(draft.priceLow, { integer: false });
    const high = parseNumber(draft.priceHigh, { integer: false });
    if (low === null || low < 0 || low > LIMITS.price) errors.priceLow = 'Enter a low amount in dollars, or leave both blank.';
    if (high === null || high < 0 || high > LIMITS.price) errors.priceHigh = 'Enter a high amount in dollars, or leave both blank.';
    if (low !== null && high !== null && !errors.priceLow && !errors.priceHigh) {
      if (low > high) errors.priceHigh = 'The high amount must be at least the low amount.';
      else preliminaryPrice = { low, high };
    }
  }

  for (const field of ['accessNotes', 'exteriorScope', 'interiorScope'] as const) {
    if (t(draft[field]).length > LIMITS.longNote) errors[field] = `Keep this under ${LIMITS.longNote} characters.`;
  }

  const referenceUrls = splitReferenceUrls(draft.referenceUrls);
  if (referenceUrls.length > LIMITS.referenceUrls) errors.referenceUrls = `Add at most ${LIMITS.referenceUrls} links.`;
  else if (referenceUrls.some((u) => !isWebUrl(u))) errors.referenceUrls = 'Put one full web address per line, each starting with https://';

  if (t(draft.followUpAt) && !isRealDate(draft.followUpAt)) errors.followUpAt = 'Enter a valid follow-up date.';

  if (Object.keys(errors).length > 0) return { errors, warnings };

  const optionalText = (v: string) => t(v) || undefined;
  const fields: ManualProspectFields = {
    name: name || undefined,
    propertyType: draft.propertyType as ManualPropertyType,
    address: { line1: street, city, state: draft.state, zip },
    coordinates,
    cleaningOpportunities,
    windowCount,
    countConfidence,
    source: { type: draft.sourceType as ManualSourceType, url: sourceUrl || undefined, note: sourceNote || undefined },
    researchedAt: draft.researchedAt,
    status: draft.status,
    internalNotes: internalNotes || undefined,
    stories,
    squareFootageMeasure,
    estimatorProjectTypeMeasure,
    officeDistanceMeasure,
    accessNotes: optionalText(draft.accessNotes),
    exteriorScope: optionalText(draft.exteriorScope),
    interiorScope: optionalText(draft.interiorScope),
    preliminaryPrice,
    referenceUrls,
    followUpAt: optionalText(draft.followUpAt),
  };
  const written = applyLegacyWriteThrough({
    kind: 'manual',
    id: '',
    dataOrigin: 'manual',
    createdAt: '',
    updatedAt: '',
    ...fields,
  });
  if (written.squareFootage !== undefined) fields.squareFootage = written.squareFootage;
  if (written.distanceFromOffice !== undefined) fields.distanceFromOffice = written.distanceFromOffice;
  if (preservedLegacySquareFootage !== undefined && fields.squareFootage === undefined) {
    fields.squareFootage = preservedLegacySquareFootage;
  }
  if (
    preservedLegacySquareFootage !== undefined &&
    previous?.squareFootageMeasure &&
    !fields.squareFootageMeasure
  ) {
    fields.squareFootageMeasure = previous.squareFootageMeasure;
  }
  return { errors, warnings, fields };
}

function preservedOutOfRangeSquareFootage(draft: ProspectDraft, previous?: ManualProspect | null): number | undefined {
  if (!previous || !isOutOfRangeLegacySquareFootage(previous.squareFootage)) return undefined;
  const raw = draft.squareFootage.trim();
  if (!raw) return undefined;
  const parsed = parseNumber(draft.squareFootage, { integer: false });
  if (parsed !== previous.squareFootage && raw !== String(previous.squareFootage)) return undefined;
  return previous.squareFootage;
}

function parseSource(
  draft: ProspectDraft,
  errors: DraftErrors,
  sourceField: DraftField,
  confidenceField: DraftField,
  noteField: DraftField,
  required: boolean
): { source?: MeasurementSourceKind; confidence?: MeasurementConfidence; note?: string } {
  const sourceRaw = String(draft[sourceField] || '').trim();
  const confidenceRaw = String(draft[confidenceField] || '').trim();
  const note = String(draft[noteField] || '').trim();
  let source: MeasurementSourceKind | undefined;
  if (sourceRaw) {
    source = measurementSource(sourceRaw);
    if (!source) errors[sourceField] = 'Choose where this measurement came from.';
  } else if (required) {
    source = 'contractor_entered';
  }
  let confidence: MeasurementConfidence | undefined;
  if (confidenceRaw) {
    confidence = measurementConfidence(confidenceRaw);
    if (!confidence) errors[confidenceField] = 'Choose low, medium, or high, or leave confidence blank.';
  }
  if (note.length > LIMITS.shortNote) errors[noteField] = `Keep the measurement note under ${LIMITS.shortNote} characters.`;
  return { source, confidence, note: note || undefined };
}

function parseNumberMeasure(
  draft: ProspectDraft,
  errors: DraftErrors,
  opts: {
    valueField: 'squareFootage' | 'distanceFromOffice';
    sourceField: DraftField;
    confidenceField: DraftField;
    noteField: DraftField;
    verified?: VerifiedMeasurement<number>;
    history?: VerifiedHistoryEntry<number>[];
    integer: boolean;
    inRange: (value: unknown) => value is number;
    rangeMessage: string;
    allowUnchangedOutOfRange?: boolean;
  }
): DualMeasurement<number> | undefined {
  const raw = draft[opts.valueField].trim();
  const meta = parseSource(draft, errors, opts.sourceField, opts.confidenceField, opts.noteField, Boolean(raw));
  let preliminary: PricingMeasurement<number> | undefined;
  if (raw) {
    const n = parseNumber(draft[opts.valueField], { integer: opts.integer });
    if (opts.allowUnchangedOutOfRange) {
      // Keep the stored out-of-range legacy number; do not promote it to a pricing slot.
    } else if (n === null || !opts.inRange(n)) errors[opts.valueField] = opts.rangeMessage;
    else if (meta.source) {
      preliminary = { value: n, source: meta.source };
      if (meta.confidence) preliminary.confidence = meta.confidence;
      if (meta.note) preliminary.note = meta.note;
    }
  }
  return compactDualMeasurement({
    preliminary,
    verified: opts.verified,
    verifiedHistory: opts.history,
  });
}

function parseProjectTypeMeasure(draft: ProspectDraft, errors: DraftErrors): DualMeasurement<ProjectType> | undefined {
  const raw = draft.estimatorProjectType;
  const meta = parseSource(
    draft,
    errors,
    'estimatorProjectTypeSource',
    'estimatorProjectTypeConfidence',
    'estimatorProjectTypeNote',
    Boolean(raw)
  );
  let preliminary: PricingMeasurement<ProjectType> | undefined;
  if (raw) {
    if (!isEstimatorProjectType(raw) || !ESTIMATOR_PROJECT_TYPES.includes(raw)) {
      errors.estimatorProjectType = 'Choose an estimator project type, or leave blank.';
    } else if (meta.source) {
      preliminary = { value: raw, source: meta.source };
      if (meta.confidence) preliminary.confidence = meta.confidence;
      if (meta.note) preliminary.note = meta.note;
    }
  }
  return compactDualMeasurement({
    preliminary,
    verified: draft.estimatorProjectTypeVerified,
    verifiedHistory: draft.estimatorProjectTypeHistory,
  });
}

/** Drops keys whose value is undefined so stored records stay compact and comparable. */
export function buildManualProspect(
  fields: ManualProspectFields,
  meta: { id: string; createdAt: string; updatedAt: string }
): ManualProspect {
  const record = { kind: 'manual', dataOrigin: 'manual', ...meta, ...fields } as ManualProspect;
  (Object.keys(record) as (keyof ManualProspect)[]).forEach((k) => {
    if (record[k] === undefined) delete record[k];
  });
  record.source = { ...record.source };
  if (record.source.url === undefined) delete record.source.url;
  if (record.source.note === undefined) delete record.source.note;
  return record;
}

const STREET_ABBREVIATIONS: Record<string, string> = {
  street: 'st',
  avenue: 'ave',
  av: 'ave',
  road: 'rd',
  drive: 'dr',
  boulevard: 'blvd',
  lane: 'ln',
  court: 'ct',
  place: 'pl',
  parkway: 'pkwy',
  highway: 'hwy',
  circle: 'cir',
  terrace: 'ter',
  trail: 'trl',
  square: 'sq',
  north: 'n',
  south: 's',
  east: 'e',
  west: 'w',
  northeast: 'ne',
  northwest: 'nw',
  southeast: 'se',
  southwest: 'sw',
};
const UNIT_WORDS = /\b(suite|ste|unit|apt|apartment|bldg|building|floor|fl|rm|room)\b.*$|#.*$/;

/** Lowercase, punctuation-free street with common words abbreviated, e.g. "120 N Elm Street" -> "120 n elm st". */
export function normalizeStreet(street: string, { dropUnit = false } = {}): string {
  let s = street.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  if (dropUnit) s = s.replace(UNIT_WORDS, '');
  return s
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => STREET_ABBREVIATIONS[w] || w)
    .join(' ');
}

const normalizeCity = (city: string) => city.toLowerCase().replace(/[^a-z]+/g, ' ').trim();

export interface DuplicateMatch {
  prospect: AnyProspect;
  /** 'same' when street and place match exactly; 'similar' when they match once suite or unit is ignored. */
  match: 'same' | 'similar';
}

/** Possible duplicates for the user to review. Nothing is merged or overwritten. */
export function findDuplicateAddresses(
  address: { line1: string; city: string; state: string; zip?: string },
  existing: AnyProspect[],
  excludeId?: string
): DuplicateMatch[] {
  const street = normalizeStreet(address.line1);
  const base = normalizeStreet(address.line1, { dropUnit: true });
  if (!base) return [];
  const zip5 = (address.zip || '').slice(0, 5);
  const city = normalizeCity(address.city);
  const matches: DuplicateMatch[] = [];
  for (const p of existing) {
    if (p.id === excludeId) continue;
    const otherZip = (p.address.zip || '').slice(0, 5);
    const samePlace =
      zip5 && otherZip
        ? zip5 === otherZip
        : normalizeCity(p.address.city) === city && p.address.state.toUpperCase() === address.state.toUpperCase();
    if (!samePlace) continue;
    if (normalizeStreet(p.address.line1) === street) matches.push({ prospect: p, match: 'same' });
    else if (normalizeStreet(p.address.line1, { dropUnit: true }) === base) matches.push({ prospect: p, match: 'similar' });
  }
  return matches;
}
