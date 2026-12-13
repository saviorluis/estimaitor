import type { ComponentType } from 'react';
import type { MarkerPricePreview } from '@/lib/prospects/pricePreview';

/**
 * The only contract the Prospects page has with a map. A vendor map (e.g. Mapbox, once approved)
 * implements these props; records only ever store plain latitude/longitude, never vendor objects.
 */
export type MarkerTone = 'commercial' | 'residential' | 'construction' | 'unclassified';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  /** Accessible name, e.g. "Quillmark Medical Pavilion, Greensboro" */
  label: string;
  tone: MarkerTone;
  /** Shown with a ring so saved leads stand out. */
  saved?: boolean;
  /** 'manual' for prospects you entered; sample markers are drawn differently so the two never blur. */
  origin?: 'sample' | 'manual';
  /**
   * Optional calculator preview for SampleMap price / status labels.
   * Ephemeral — never stored on the prospect. `none` when unavailable or sample data.
   * Incomplete may include `missing` for non-dollar “Needs measurements” cues.
   */
  pricePreview?: MarkerPricePreview;
}

export interface MapAdapterProps {
  markers: MapMarker[];
  selectedId: string | null;
  highlightedId: string | null;
  onSelect: (id: string) => void;
  onHighlight: (id: string | null) => void;
  /** Visible map name for screen readers, e.g. "Sample map of prospects" */
  ariaLabel: string;
  /**
   * When true, show calculator price labels on ready markers.
   * Default / omitted is off — markers keep service-type colors only; never invent $.
   */
  showPriceEstimates?: boolean;
}

export type MapAdapter = ComponentType<MapAdapterProps>;
