import { BankSiteSchema, DeskSiteSchema, type BankSite, type DeskSite } from "@bb/schemas";
import deskJson from "../../../sites/blood-bridge.json";
// Vite binds this import to one site. Tests use Northgate by default.
import bankJson from "#bank-site";

export const BANK: BankSite = BankSiteSchema.parse(bankJson);
export const DESK: DeskSite = DeskSiteSchema.parse(deskJson);

export function originOf(site: DeskSite | BankSite): string {
  return import.meta.env.PROD && site.origins.prod ? site.origins.prod : site.origins.local;
}

export const holdPattern = new RegExp(`\\b${BANK.holdPrefix}-[A-Z0-9]{6}\\b`, "i");
