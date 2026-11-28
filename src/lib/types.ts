export type Dir = "sent" | "received";

export interface Card {
  id: string;
  dir: Dir;
  /** partner location */
  lat: number;
  lon: number;
  /** Absent by default: build_dataset.py strips usernames from the published
   *  artifact. Present only in an INCLUDE_NAMES=1 private build. */
  user?: string;
  /** partner country, ISO-3166 alpha-2 */
  country: string;
  country_name: string;
  /** GeoNames city, and "City, Region" when the region adds information */
  city: string;
  region: string;
  place: string;
  /** where YOU were — home, or a travel origin (London, Vancouver, Belgrade) */
  olat: number;
  olon: number;
  origin: string;
  /** unix seconds. `sent` is derived (received − days), so it is day-accurate. */
  sent: number;
  received: number;
  days: number;
  km: number;
  miles: number;
}

export interface CountryRow {
  code: string; name: string; sent: number; received: number; total: number;
  km?: number; medianDays?: number; cities?: number;
  firstYear?: number; lastYear?: number;
  topCity?: { place: string; n: number } | null;
}
export interface Bucket { from: number; to: number; n: number }
export interface RecordCard {
  id: string; dir: Dir; user?: string; country_name: string;
  days: number; km: number; miles: number; received: number;
}

export interface Summary {
  generated: number;
  totals: { cards: number; sent: number; received: number; countries: number; partners: number;
            partnersUnknown: number; sentTo: number; receivedFrom: number; mutual: number;
            km: number; miles: number };
  perYear: { year: number; sent: number; received: number }[];
  topCities: { city: string; region: string; place: string; country: string; n: number }[];
  cities: number;
  topCountries: CountryRow[];
  allCountries: CountryRow[];
  travelDays: Record<Dir, Bucket[]>;
  distance: Bucket[];
  origins: { name: string; lat: number; lon: number; n: number }[];
  records: Record<"fastest" | "slowest" | "farthest" | "nearest", RecordCard>;
  medianDays: Record<Dir, number>;
}
