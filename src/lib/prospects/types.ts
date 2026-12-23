import type { ProjectType, WindowServiceSides } from '@/lib/types';

/** Stored estimator ProjectType values. Independent of propertyType and researchProjectType. */
export const ESTIMATOR_PROJECT_TYPES = [
  'restaurant',
  'fast_food',
  'medical',
  'retail',
  'office',
  'industrial',
  'educational',
  'hotel',
  'jewelry_store',
  'grocery_store',
  'hardware_store',
  'yoga_studio',
  'kids_fitness',
  'bakery',
  'interactive_toy_store',
  'church',
  'arcade',
  'coffee_shop',
  'fire_station',
  'home_renovation',
  'building_shell',
  'assisted_living',
  'truck_stop',
  'luxury_garage',
  'other',
] as const satisfies readonly ProjectType[];

/** How sure we are about a single fact shown on a prospect. */
export type FactKind = 'verified' | 'reported' | 'estimated';
export type Confidence = 'high' | 'medium' | 'low';

export interface Fact<T> {
  value: T;
  kind: FactKind;
  sourceId?: string;
  confidence?: Confidence;
  /** ISO date (YYYY-MM-DD) */
  verifiedAt?: string;
  /** Required whenever kind is 'estimated'. */
  assumption?: string;
}

export type SourceType =
  | 'official_procurement'
  | 'public_permit'
  | 'official_announcement'
  | 'licensed_api'
  | 'authorized_feed'
  | 'user_supplied'
  | 'site_visit'
  | 'sample';

export interface Source {
  id: string;
  type: SourceType;
  name: string;
  url?: string;
  /** ISO date (YYYY-MM-DD) */
  retrievedAt: string;
  termsNote?: string;
}

export type ProspectCategory = 'commercial' | 'residential';
export type DataOrigin = 'sample' | 'manual' | 'import' | 'feed';

export interface ProspectAddress {
  line1: string;
  city: string;
  state: string;
  zip?: string;
}

export interface ProspectLocation {
  lat: number;
  lng: number;
  precision: 'rooftop' | 'street' | 'zip' | 'approximate';
  sourceId: string;
}

interface ProspectBase {
  id: string;
  name: string;
  category: ProspectCategory;
  address: ProspectAddress;
  location: ProspectLocation;
  /** Sample records are always labeled as such in the UI. */
  dataOrigin: DataOrigin;
  sources: Source[];
  /** ISO date (YYYY-MM-DD) */
  lastVerifiedAt?: string;
  notes?: string;
}

export interface PropertyProspect extends ProspectBase {
  kind: 'property';
  buildingType: Fact<string>;
  mapsToProjectType?: ProjectType;
  squareFootage?: Fact<number>;
  stories?: Fact<number>;
  windows?: { standard?: Fact<number>; large?: Fact<number>; highAccess?: Fact<number> };
  accessNotes?: string;
}

export interface Milestone {
  label: string;
  /** ISO date (YYYY-MM-DD) */
  date?: string;
  kind: FactKind;
  sourceId?: string;
  assumption?: string;
}

export interface ConstructionProspect extends ProspectBase {
  kind: 'construction';
  projectType: string;
  mapsToProjectType?: ProjectType;
  squareFootage?: Fact<number>;
  generalContractor?: Fact<string>;
  bidDeadline?: Fact<string>;
  milestones: Milestone[];
  estimatedCompletion?: Fact<string>;
}

export type Prospect = PropertyProspect | ConstructionProspect;

export const MANUAL_PROPERTY_TYPES = ['residential', 'commercial', 'construction', 'unclassified'] as const;
export type ManualPropertyType = (typeof MANUAL_PROPERTY_TYPES)[number];

/**
 * Coarse quote destination / future map-preview key.
 * Distinct from propertyType, researchProjectType, and estimator CleaningType subtypes.
 */
export const CLEANING_OPPORTUNITY_KINDS = [
  'window_cleaning',
  'final_cleaning',
  'vct_only',
  'pressure_washing',
  'janitorial',
] as const;
export type CleaningOpportunityKind = (typeof CLEANING_OPPORTUNITY_KINDS)[number];
export const CLEANING_OPPORTUNITY_LABELS: Record<CleaningOpportunityKind, string> = {
  window_cleaning: 'Window cleaning',
  final_cleaning: 'Final / post-construction cleaning',
  vct_only: 'VCT only',
  pressure_washing: 'Pressure washing',
  janitorial: 'Janitorial contract',
};

/**
 * Extensible Cleaning Opportunity storage. This milestone uses `primary` only;
 * `additional` is reserved so the schema is not a dead-end single enum.
 */
export interface CleaningOpportunities {
  primary: CleaningOpportunityKind;
  /** Reserved for later multi-service prospects; unused/empty this milestone. */
  additional?: CleaningOpportunityKind[];
}

/** Only 'verified' means a person confirmed the count; every other level is an estimate. */
export const COUNT_CONFIDENCES = ['low', 'medium', 'high', 'verified'] as const;
export type CountConfidence = (typeof COUNT_CONFIDENCES)[number];
export const COUNT_CONFIDENCE_LABELS: Record<CountConfidence, string> = {
  low: 'Low confidence',
  medium: 'Medium confidence',
  high: 'High confidence',
  verified: 'Verified',
};

export const MANUAL_SOURCE_TYPES = [
  'site_visit',
  'client_provided',
  'public_record',
  'online_listing',
  'drive_by',
  'past_job',
  'other',
] as const;
export type ManualSourceType = (typeof MANUAL_SOURCE_TYPES)[number];
export const MANUAL_SOURCE_LABELS: Record<ManualSourceType, string> = {
  site_visit: 'Site visit',
  client_provided: 'Provided by owner or client',
  public_record: 'Public record',
  online_listing: 'Online listing',
  drive_by: 'Drive-by observation',
  past_job: 'Past job records',
  other: 'Other',
};

export const PROSPECT_STATUSES = ['new', 'researching', 'ready_to_quote', 'quoted', 'follow_up', 'won', 'lost'] as const;
export type ProspectStatus = (typeof PROSPECT_STATUSES)[number];
export const PROSPECT_STATUS_LABELS: Record<ProspectStatus, string> = {
  new: 'New',
  researching: 'Researching',
  ready_to_quote: 'Ready to quote',
  quoted: 'Quoted',
  follow_up: 'Follow-up',
  won: 'Won',
  lost: 'Lost',
};

/** Provenance for rows imported from JAC Research CSV V1. Never invents IDs or claims sameness. */
export interface ImportMeta {
  format: 'jac-research-csv-v1';
  /** Preserved from CSV `record_id` when present and valid. Not used as the storage id. */
  recordId?: string;
  /** Preserved from CSV `property_id` when present and valid. Never invented. */
  propertyId?: string;
  /** Raw `source` cell when it was not a ManualSourceType enum value. */
  sourceRaw?: string;
  /**
   * Raw `confidence` from the research CSV. This is research confidence, not window-count
   * confidence and not a cleaning-type signal.
   */
  confidenceRaw?: string;
  /** Extra recognized-but-unused or unknown CSV columns, preserved as text. */
  unknownFields?: Record<string, string>;
}

export const MEASUREMENT_SOURCE_KINDS = [
  'contractor_entered',
  'site_visit',
  'client_provided',
  'public_record',
  'listing',
  'drive_by',
  'past_job',
  'trusted_document',
  'legacy_unspecified',
] as const;
export type MeasurementSourceKind = (typeof MEASUREMENT_SOURCE_KINDS)[number];
export const MEASUREMENT_SOURCE_LABELS: Record<MeasurementSourceKind, string> = {
  contractor_entered: 'Contractor entered',
  site_visit: 'Site visit',
  client_provided: 'Client provided',
  public_record: 'Public record',
  listing: 'Listing',
  drive_by: 'Drive-by',
  past_job: 'Past job',
  trusted_document: 'Trusted document',
  legacy_unspecified: 'Legacy unspecified',
};

export const MEASUREMENT_CONFIDENCES = ['low', 'medium', 'high'] as const;
export type MeasurementConfidence = (typeof MEASUREMENT_CONFIDENCES)[number];

export interface PricingMeasurement<T> {
  value: T;
  source: MeasurementSourceKind;
  /** Never upgrades a measurement to verified. */
  confidence?: MeasurementConfidence;
  note?: string;
}

export interface VerifiedMeasurement<T> extends PricingMeasurement<T> {
  /** ISO date (YYYY-MM-DD); required. */
  verifiedAt: string;
}

export interface VerifiedHistoryEntry<T> {
  value: T;
  source: MeasurementSourceKind;
  verifiedAt: string;
  note?: string;
  /** ISO date this entry was appended. */
  recordedAt: string;
  reason: 'replaced' | 'unverified';
}

export interface DualMeasurement<T> {
  preliminary?: PricingMeasurement<T>;
  verified?: VerifiedMeasurement<T>;
  /**
   * Append-only prior verified measurements. Compatible with localStorage.
   * Not a general audit log. Never rewritten or truncated by later edits.
   */
  verifiedHistory?: VerifiedHistoryEntry<T>[];
}

/** A real prospect entered by hand or imported. Stored in browser storage, never in the sample-data file. */
export interface ManualProspect {
  kind: 'manual';
  id: string;
  dataOrigin: 'manual' | 'import';
  name?: string;
  propertyType: ManualPropertyType;
  address: Required<ProspectAddress>;
  coordinates?: { lat: number; lng: number };
  /** Optional; when present it always has a confidence. Research total only — not a priced split. */
  windowCount?: number;
  countConfidence?: CountConfidence;
  /** Explicit quote-ready split. Absent unless saved; never inferred from windowCount. */
  standardWindows?: number;
  largeWindows?: number;
  highAccessWindows?: number;
  windowServiceSides?: WindowServiceSides;
  /** Legacy write-through: best available in-range office distance. Stage A still reads this. */
  distanceFromOffice?: number;
  contactName?: string;
  contactPhone?: string;
  contactEmail?: string;
  source: { type: ManualSourceType; url?: string; note?: string };
  /** ISO date (YYYY-MM-DD) */
  researchedAt: string;
  status: ProspectStatus;
  internalNotes?: string;
  stories?: number;
  /** Legacy write-through: best available in-range square footage. */
  squareFootage?: number;
  /** Dual preliminary/verified square footage. Optional; absent on old records. */
  squareFootageMeasure?: DualMeasurement<number>;
  /** Dual estimator ProjectType. Never copied from propertyType or researchProjectType. */
  estimatorProjectTypeMeasure?: DualMeasurement<ProjectType>;
  /** Dual one-way miles from the office. */
  officeDistanceMeasure?: DualMeasurement<number>;
  accessNotes?: string;
  exteriorScope?: string;
  interiorScope?: string;
  /** Rough research figure only. The estimator is the source of truth for pricing. */
  preliminaryPrice?: { low: number; high: number };
  referenceUrls: string[];
  /** ISO date (YYYY-MM-DD) */
  followUpAt?: string;
  /**
   * Research `project_type` from import. Distinct from `propertyType` (residential/commercial/construction/unclassified)
   * and from estimator cleaning type. Free-text or known estimator ProjectType strings; never applied as pricing.
   */
  researchProjectType?: string;
  /**
   * Cleaning Opportunity (UI label). Primary quote destination / map-preview key.
   * Absent on legacy prospects. Final-clean subtypes are never stored here.
   */
  cleaningOpportunities?: CleaningOpportunities;
  /** Present when dataOrigin is 'import'. */
  importMeta?: ImportMeta;
  createdAt: string;
  updatedAt: string;
}

export type AnyProspect = Prospect | ManualProspect;

/** Filter-bar tabs. Construction and unclassified get their own tabs; sample buildings use category. */
export type ProspectSegment = 'all' | 'commercial' | 'residential' | 'construction' | 'unclassified';

export const LEAD_STATUSES = [
  'new',
  'researching',
  'contacted',
  'site_visit',
  'quoted',
  'won',
  'lost',
  'not_a_fit',
] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: 'New',
  researching: 'Researching',
  contacted: 'Contacted',
  site_visit: 'Site visit',
  quoted: 'Quoted',
  won: 'Won',
  lost: 'Lost',
  not_a_fit: 'Not a fit',
};

export interface LeadNote {
  /** ISO timestamp */
  at: string;
  text: string;
}

export interface SavedLead {
  id: string;
  prospectId: string;
  status: LeadStatus;
  notes: LeadNote[];
  /** ISO date (YYYY-MM-DD) */
  followUpAt?: string;
  createdAt: string;
  updatedAt: string;
}
