export interface FootprintProvince {
  name: string;
  count: number;
  cityCount: number;
  firstDate: string;
  lastDate: string;
  cities: string[];
  cover: string;
  summary: string;
  source: string;
}

export interface FootprintRecord {
  id: string;
  journeyId: string;
  date: string;
  province: string;
  city: string;
  place: string;
  title: string;
  note: string;
  category: string;
  lat: number;
  lng: number;
  photos: string[];
  source: string;
}

export interface FootprintJourney {
  id: string;
  date: string;
  title: string;
  destination: string;
  track: [number, number, string?][];
}

export interface FootprintsPayload {
  schemaVersion: number;
  coordinateSystem: string;
  sourceNote: string;
  privacy: string;
  title: string;
  subtitle: string;
  intro: string;
  provinces: FootprintProvince[];
  records: FootprintRecord[];
  journeys: FootprintJourney[];
}

export interface ProvinceGeo {
  name: string;
  adcode: number;
  center: [number, number];
  rings: [number, number][][];
}

export interface ChinaGeoPayload {
  provinces: ProvinceGeo[];
  seaIslands?: [number, number][][];
}

export type ScopeLevel = 'country' | 'province' | 'city';

export interface ScopeState {
  level: ScopeLevel;
  province: string;
  city: string;
  journeyId: string;
  recordId: string;
}

export const fmtDate = (v?: string): string => (v ? v.slice(0, 10) : '');

export const fmtDateSpan = (first?: string, last?: string): string => {
  const a = fmtDate(first);
  const b = fmtDate(last);
  if (!a && !b) return '—';
  return a === b || !b ? a : `${a} — ${b}`;
};

export const fmtCoord = (lat?: number, lng?: number): string => {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return '';
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lng >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(4)}°${ns}  ${Math.abs(lng).toFixed(4)}°${ew}`;
};

export const categoryLabel = (cat?: string): string =>
  ({ SCENERY: '风物', FOOD: '饮食', NOTE: '随记', TRANSIT: '途经' }[cat ?? ''] ?? '现场');
