import { Panel } from "@bb/ui";
import { MapPin } from "lucide-react";
import { BANK, DESK } from "../sites.js";

/** Where the bank is and how far it is from the hospital desk, as sample data. */
export function BankDetails() {
  return (
    <Panel title="About this bank" icon={MapPin}>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
        <dt className="text-muted">Address</dt>
        <dd>{BANK.address}</dd>
        <dt className="text-muted">From {DESK.hospital}</dt>
        <dd className="num">{BANK.travelMinutes} min</dd>
        <dt className="text-muted">Component</dt>
        <dd>Red cells only</dd>
      </dl>
      <p className="mt-3 text-sm text-muted">
        {BANK.name} is a fictional blood bank. Its stock is sample data for this demonstration.
      </p>
    </Panel>
  );
}
