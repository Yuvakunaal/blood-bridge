import { call, prefix, receipt, type Message, type Reply } from "./protocol.js";
interface Stock {
  group: string;
  units: number;
  earliestExpiry: string | null;
  updatedAt: string;
}

export function bankScript(results: Message[]): Reply {
  if (!results.length) return call("website_get_stock", { group: "O-" });
  const row = receipt<{ rows: Stock[] }>(results[0])?.rows?.find((r) => r.group === "O-");
  if (!row || !row.units || !row.earliestExpiry)
    return prefix + "No O-negative stock was confirmed.";
  // A machine-readable reply for the desk. The stock action owns these values.
  return (
    prefix +
    JSON.stringify({
      group: row.group,
      unitsAvailable: row.units,
      earliestExpiry: row.earliestExpiry,
      updatedAt: row.updatedAt,
    })
  );
}
