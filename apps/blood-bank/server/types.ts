import type { BloodGroup } from "@bb/blood-rules";

/*
 * What Northgate's API returns. The page, the action bridge and the hold window read these
 * shapes; only the server writes them.
 */

export interface ApiRefusal {
  uncertain?: boolean;
  ok: false;
  reason: string;
  /** The field the reason is about, when there is one. */
  field?: string;
}

export interface ApiStockRow {
  group: BloodGroup;
  units: number;
  /** YYYY-MM-DD, or null when there are no units. */
  earliestExpiry: string | null;
  /** ISO date-time, UTC. */
  updatedAt: string;
  unitIds: string[];
  /** Units of this group held by pending holds. Still in stock until staff approve. */
  held: number;
  /** When staff last edited this group's stock (ISO, UTC), or null: none recorded. */
  editedAt: string | null;
}

export interface ApiBank {
  id: string;
  name: string;
  address: string;
  travelMinutes: number;
}

export interface ApiStock {
  ok: true;
  bank: ApiBank;
  stockVersion: number;
  /** When this answer was read, ISO date-time. */
  readAt: string;
  rows: ApiStockRow[];
}

export const HOLD_STATUSES = ["pending", "approved", "rejected", "expired"] as const;
export type HoldStatus = (typeof HOLD_STATUSES)[number];

export interface ApiHold {
  requestingDesk?: string;
  additional?: ApiHold[];
  /** Northgate's hold reference, such as NGH-7K2Q9D. */
  reference: string;
  /** Blood Bridge's request reference, such as BB-4M8XQ2. */
  requestRef: string;
  group: BloodGroup;
  units: number;
  /** ISO date-time, UTC. */
  neededBy: string;
  status: HoldStatus;
  /** Why it was rejected or expired. */
  reason: string | null;
  /** The units released to the hold on approval. */
  unitIds: string[];
  createdAt: string;
  decidedAt: string | null;
}

export interface ApiHoldCheck {
  additional?: ApiHoldCheck[];
  ok: true;
  group: BloodGroup;
  units: number;
  neededBy: string;
  requestRef: string;
  /** Units of the group in stock now. */
  inStock: number;
  /** Units of the group held by other pending holds. */
  held: number;
  /** Units free to hold: in stock minus held. */
  free: number;
  earliestExpiry: string | null;
}

export interface ApiHoldList {
  ok: true;
  pending: ApiHold[];
  /** The latest decided or expired holds, newest first. */
  recent: ApiHold[];
}
