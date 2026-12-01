export type AppRole = "passenger" | "driver" | "admin";
export type DriverStatus = "incomplete" | "pending_review" | "approved" | "rejected" | "suspended";
export type RideRequestStatus = "searching" | "accepted" | "cancelled" | "no_drivers" | "expired";
export type OfferStatus = "pending" | "accepted" | "declined" | "expired" | "cancelled";
export type TripStatus = "accepted" | "arrived" | "in_progress" | "awaiting_payment" | "completed" | "cancelled";
export type PaymentStatus = "pending" | "success" | "failed" | "refunded" | "abandoned";
export type WithdrawalStatus = "pending" | "approved" | "rejected" | "paid";
export type VehicleCategory = "economy" | "comfort" | "executive" | "xl";
export type DocumentType =
  | "profile_photo"
  | "government_id"
  | "drivers_license"
  | "vehicle_photo"
  | "vehicle_ownership"
  | "insurance"
  | "other";

/** The status chips shown across the apps. */
export type RideDisplayStatus =
  | "offline"
  | "online"
  | "searching"
  | "driver_assigned"
  | "approaching"
  | "arrived"
  | "in_progress"
  | "awaiting_payment"
  | "completed"
  | "cancelled";

export const RIDE_STATUS_LABEL: Record<RideDisplayStatus, string> = {
  offline: "Offline",
  online: "Online",
  searching: "Searching",
  driver_assigned: "Driver assigned",
  approaching: "Approaching",
  arrived: "Driver arrived",
  in_progress: "In progress",
  awaiting_payment: "Awaiting payment",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const DRIVER_STATUS_LABEL: Record<DriverStatus, string> = {
  incomplete: "Incomplete",
  pending_review: "Pending review",
  approved: "Approved",
  rejected: "Rejected",
  suspended: "Suspended",
};

export const DOCUMENT_LABEL: Record<DocumentType, string> = {
  profile_photo: "Profile photo",
  government_id: "Government-issued ID",
  drivers_license: "Driving licence",
  vehicle_photo: "Vehicle photograph",
  vehicle_ownership: "Ownership / authorisation",
  insurance: "Insurance certificate",
  other: "Other document",
};

export const VEHICLE_CATEGORY_LABEL: Record<VehicleCategory, string> = {
  economy: "Economy",
  comfort: "Comfort",
  executive: "Executive",
  xl: "XL (6 seats)",
};

export function tripDisplayStatus(status: TripStatus, driverDistanceToPickupM?: number | null): RideDisplayStatus {
  if (status === "accepted") {
    return driverDistanceToPickupM != null && driverDistanceToPickupM < 1000 ? "approaching" : "driver_assigned";
  }
  return status;
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => n.toString().padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatDistance(m: number): string {
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
}
