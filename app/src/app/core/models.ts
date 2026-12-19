export type Role = 'RIDER' | 'DRIVER' | 'ADMIN';
export type VehicleType =
  | 'BIKE'
  | 'E_BIKE'
  | 'TOTO_SHARING'
  | 'TOTO_PERSONAL'
  | 'AUTO'
  | 'CAB'
  | 'CAB_AC'
  | 'CAB_XL'
  | 'TOTO_GOODS'
  | 'MARUTI_FULL'
  | 'MOTORVAN_FULL';
export type RideStatus = 'SCHEDULED' | 'BIDDING' | 'ACCEPTED' | 'ARRIVED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type PaymentMode = 'CASH' | 'UPI';

export interface User {
  _id: string;
  name: string;
  phone: string;
  role: Role;
  rating: number;
  totalRides: number;
  photoUrl?: string;
  isBlocked: boolean;
  pendingPenalty: number;
  penaltyDriverUpi?: string;
  // driver
  vehicleType?: VehicleType;
  vehicleNumber?: string;
  upiId?: string;
  isVerified?: boolean;
  verificationStatus?: VerificationStatus;
  verificationNote?: string;
  isOnline?: boolean;
  assignedRouteId?: string | null;
  passExpiryDate?: string;
  createdAt?: string;
  // dual mode: a rider who also drives part-time
  partTime?: boolean;
  helmetPledge?: boolean;
  heading?: { lat: number; lng: number; name: string; until: string; home?: boolean } | null;
  /** Driver: saved "Going home" place */
  homePlace?: { lat: number; lng: number; name: string } | null;
}

export type VerificationStatus = 'NOT_SUBMITTED' | 'PENDING' | 'APPROVED' | 'REJECTED';
export type DocType = 'DL' | 'RC' | 'ID' | 'VEHICLE' | 'SELFIE';
export type ReviewStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DriverDocument {
  _id: string;
  type: DocType;
  status: ReviewStatus;
  note?: string;
  size?: number;
  updatedAt: string;
}

export interface VerificationInfo {
  status: VerificationStatus;
  note?: string;
  required: DocType[];
  documents: DriverDocument[];
}

export interface VehicleChangeRequest {
  _id: string;
  fromType?: VehicleType;
  fromNumber?: string;
  vehicleType: VehicleType;
  vehicleNumber: string;
  reason?: string;
  status: ReviewStatus;
  note?: string;
  createdAt: string;
  reviewedAt?: string;
}

/** A GPS fix from the rider's phone. */
export interface GpsPoint {
  lat: number;
  lng: number;
  accuracy?: number | null;
  at: string;
}

export interface Landmark {
  _id: string;
  zone: string;
  name: string;
  bnName?: string;
  lat: number;
  lng: number;
  isPopular?: boolean;
  distanceKm?: number;
  /** An exact map pin: lat/lng are the pin; name/zone come from the nearest saved place. */
  pin?: boolean;
}

export type TripType = 'CITY' | 'OUTSTATION';
export interface OutstationInfo {
  roundTrip: boolean;
  returnAt?: string;
  nights?: number;
}

export interface FareEstimate {
  vehicleType: VehicleType;
  distanceKm: number;
  recommendedFare: number;
  minOffer: number;
  isNightSurge: boolean;
  capacity: string;
  /** outstation only */
  perKm?: number;
  nights?: number;
  driverFareRange?: { min: number; max: number; recommended: number; count: number } | null;
  promo?: {
    code: string;
    percent: number;
    expiresAt: string | null;
    standardMeterFare: number;
    memberPromoFare: number;
  } | null;
}

export interface DriverCard {
  _id: string;
  name: string;
  phone?: string;
  rating: number;
  totalRides?: number;
  vehicleType: VehicleType;
  vehicleNumber: string;
  upiId?: string;
  photoUrl?: string;
  distanceToPickupKm?: number;
}

export interface RiderCard {
  _id: string;
  name: string;
  phone: string;
  rating: number;
  photoUrl?: string;
}

export type ServiceType = 'RIDE' | 'PARCEL';
export type ParcelItem = 'DOCUMENTS' | 'FOOD' | 'CLOTHES' | 'ELECTRONICS' | 'MEDICINE' | 'OTHER';
export interface ParcelInfo {
  itemType: ParcelItem;
  description?: string;
  receiverName?: string; // rider + assigned driver only
  receiverPhone?: string; // rider + assigned driver only
}

export interface Ride {
  _id: string;
  status: RideStatus;
  vehicleType: VehicleType;
  pickupLandmark: Landmark;
  dropLandmark: Landmark;
  viaStops?: Landmark[];
  arrivedAt?: string;
  waitingMinutes?: number;
  waitingFee?: number;
  noShow?: boolean;
  waitRules?: { freeMin: number; perMin: number; maxMin: number; noShowFee: number };
  landmarkNote?: string;
  pickupGps?: GpsPoint | null;
  riderLive?: GpsPoint | null;
  distanceKm: number;
  recommendedFare: number;
  offeredFare: number;
  standardMeterFare?: number;
  memberPromoFare?: number;
  promoCode?: string;
  promoPercent?: number | null;
  promoExpiresAt?: string | null;
  finalAgreedFare?: number;
  paymentMode: PaymentMode;
  isNightSurge: boolean;
  searchExpiresAt?: string;
  /** Current search ring (1 / 2 / 3 km) while BIDDING. */
  searchRadiusKm?: number | null;
  /** Search wave (0.5 / 1.2 / 2.5 / 3 km) and the pickup fuel bonus added to the offer. */
  wave?: number;
  fuelBonus?: number;
  /** The rider's favourite driver is seeing it alone right now. */
  favoriteFirst?: boolean;
  favoriteUntil?: string | null;
  acceptedAt?: string;
  startedAt?: string;
  completedAt?: string;
  cancelledBy?: Role | 'SYSTEM' | null;
  cancelReason?: string;
  penaltyApplied?: boolean;
  startPin?: number | null; // rider only
  driver?: DriverCard | null;
  rider?: RiderCard | null; // driver only
  bids?: CounterBid[];
  createdAt: string;
  serviceType?: ServiceType;
  tripType?: TripType;
  outstation?: OutstationInfo | null;
  parcel?: ParcelInfo | null;
  scheduledAt?: string | null;
  dispatchedAt?: string | null;
}

/** A driver's counter offer as received by the rider. */
export interface CounterBid {
  rideId: string;
  driverId: string;
  driver: DriverCard;
  amount: number;
  distanceToPickupKm: number | null;
  reason: 'FAR_PICKUP' | 'PEAK_TRAFFIC' | 'NIGHT_SURGE' | 'DRIVER_RATE';
  expiresAt: string;
}

/** Incoming request card shown to drivers. */
export interface RideAlert {
  rideId: string;
  vehicleType: VehicleType;
  pickup: Landmark;
  drop: Landmark;
  viaStops?: Landmark[];
  landmarkNote?: string;
  hasExactPickup?: boolean;
  distanceKm: number;
  offeredFare: number;
  recommendedFare: number;
  paymentMode: PaymentMode;
  isNightSurge: boolean;
  distanceToPickupKm: number | null;
  riderName: string;
  riderRating: number;
  /** Rider earned VIP by referring friends: highlight the card. */
  riderVip?: boolean;
  alertExpiresAt: string;
  searchExpiresAt?: string;
  /** Shown again after the rider said no to this driver's price. */
  declinedAmount?: number | null;
  /** Re-shown request (missed or declined earlier). */
  again?: boolean;
  /** Gold "long trip" alert (over 8 km or outstation). */
  longTrip?: boolean;
  /** Pickup fuel bonus already in offeredFare. */
  fuelBonus?: number;
  /** This rider saved me as their driver (my QR). */
  favorite?: boolean;
  /** 1-tap "counter with my rate" amount (null when my rate is not above the offer). */
  myRateFare?: number | null;
  serviceType?: ServiceType;
  tripType?: TripType;
  outstation?: OutstationInfo | null;
  parcel?: ParcelInfo | null;
  scheduledAt?: string | null;
}

export interface TotoRoute {
  _id: string;
  routeName: string;
  bnRouteName?: string;
  orderedLandmarks: Landmark[];
}

export interface AppConfig {
  supportWhatsApp: string;
  companyUpiId: string;
  companyUpiName: string;
  passPlans: Record<'DAY' | 'WEEK', { price: number; days: number; label: string }>;
  bidFloorRatio: number;
  lateCancelMinutes: number;
  lateCancelPenalty: number;
  /** Live city fares from Admin -> Prices (base + per km x distance, never below min). */
  rateCard?: Record<string, { base: number; perKm: number; min: number; capacity?: number }>;
  searchWindowSec: number;
  /** Search widens through these radii, one step every stepSec. */
  counterBidSec: number;
  driverAlertSec: number;
}

/** Socket ack shape. */
export interface Ack<T = unknown> {
  ok: boolean;
  error?: string;
  code?: string;
  [k: string]: unknown;
  data?: T;
}
