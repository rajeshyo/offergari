import { VehicleType } from './models';

export interface VehicleMeta {
  type: VehicleType;
  emoji: string;
  en: string;
  bn: string;
  capEn: string;
  capBn: string;
  minFare: number;
}

/** Display metadata for every vehicle class (prices are authoritative on the server). */
export const ALL_VEHICLES: VehicleMeta[] = [
  { type: 'BIKE', emoji: '🏍️', en: 'Bike', bn: 'বাইক', capEn: '1 rider', capBn: '১ জন', minFare: 25 },
  { type: 'E_BIKE', emoji: '🛵', en: 'E-Bike', bn: 'ইলেকট্রিক বাইক', capEn: '1 rider • electric', capBn: '১ জন • ইলেকট্রিক', minFare: 20 },
  { type: 'TOTO_SHARING', emoji: '🛺', en: 'Toto Sharing', bn: 'টোটো শেয়ার', capEn: '1 seat • shared', capBn: '১ সিট • শেয়ার', minFare: 15 },
  { type: 'TOTO_PERSONAL', emoji: '🛺', en: 'Toto Reserve', bn: 'টোটো রিজার্ভ', capEn: 'Up to 4 riders', capBn: '৪ জন পর্যন্ত', minFare: 35 },
  { type: 'AUTO', emoji: '🛺', en: 'Auto', bn: 'অটো', capEn: 'Up to 3 riders', capBn: '৩ জন পর্যন্ত', minFare: 35 },
  { type: 'CAB', emoji: '🚕', en: 'Cab Non AC', bn: 'ক্যাব নন-এসি', capEn: 'Up to 4 riders', capBn: '৪ জন পর্যন্ত', minFare: 80 },
  { type: 'CAB_AC', emoji: '🚖', en: 'Cab AC', bn: 'ক্যাব এসি', capEn: 'Up to 4 riders • AC', capBn: '৪ জন পর্যন্ত • এসি', minFare: 100 },
  { type: 'CAB_XL', emoji: '🚙', en: 'Cab XL', bn: 'ক্যাব XL', capEn: 'Up to 6 riders • AC', capBn: '৬ জন পর্যন্ত • এসি', minFare: 130 },
  { type: 'TOTO_GOODS', emoji: '📦', en: 'Toto Goods', bn: 'মাল টোটো', capEn: 'Up to 300 kg', capBn: '৩০০ কেজি পর্যন্ত', minFare: 45 },
  { type: 'MARUTI_FULL', emoji: '🚐', en: 'Maruti Van', bn: 'মারুতি ভ্যান', capEn: 'Up to 500 kg', capBn: '৫০০ কেজি পর্যন্ত', minFare: 60 },
  { type: 'MOTORVAN_FULL', emoji: '🚚', en: 'Motor Van', bn: 'মোটর ভ্যান', capEn: 'Up to 800 kg', capBn: '৮০০ কেজি পর্যন্ত', minFare: 75 },
];

/** Services offered in the app, in display order. */
export const OFFERED: VehicleType[] = ['BIKE', 'CAB', 'CAB_AC', 'CAB_XL', 'E_BIKE', 'TOTO_PERSONAL', 'TOTO_SHARING', 'AUTO'];
export const VEHICLES: VehicleMeta[] = OFFERED.map((t) => ALL_VEHICLES.find((v) => v.type === t)!);

export const vehicleMeta = (t?: VehicleType | null): VehicleMeta =>
  ALL_VEHICLES.find((v) => v.type === t) ?? ALL_VEHICLES[0];
