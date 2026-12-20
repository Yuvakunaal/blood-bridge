import { BankSiteSchema, DeskSiteSchema, type BankSite, type DeskSite } from "@bb/schemas";
import deskJson from "../../../sites/blood-bridge.json";

/*
 * The bank this build is for, picked by the Vite mode (`vite --mode northgate`), and the
 * hospital desk that calls it. Every site file is checked against the schema at load.
 */
const files = import.meta.glob<{ default: unknown }>("../../../sites/*.json", { eager: true });

function bankFor(mode: string): BankSite {
  const file = files[`../../../sites/${mode}.json`];
  if (!file) throw new Error(`No sites/${mode}.json for this bank build.`);
  return BankSiteSchema.parse(file.default);
}

// Unit tests run in Vite's "test" mode and use Northgate.
export const BANK: BankSite = bankFor(
  import.meta.env.MODE === "test" ? "northgate" : import.meta.env.MODE,
);
export const DESK: DeskSite = DeskSiteSchema.parse(deskJson);

export function originOf(site: DeskSite | BankSite): string {
  return import.meta.env.PROD && site.origins.prod ? site.origins.prod : site.origins.local;
}

export const holdPattern = new RegExp(`\\b${BANK.holdPrefix}-[A-Z0-9]{6}\\b`, "i");
