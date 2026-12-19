/*
 * How a bank's stock of one group reads: none, low or available. One rule for the bank's
 * stock board and for the desk's chat answers.
 */

/** At or below this many units a group shows as low. */
export const LOW_STOCK_UNITS = 3;
/** Units expiring within this many days are flagged. */
export const EXPIRES_SOON_DAYS = 3;

export type StockLevel = "none" | "low" | "available";

export function stockLevel(units: number): StockLevel {
  if (units <= 0) return "none";
  return units <= LOW_STOCK_UNITS ? "low" : "available";
}
