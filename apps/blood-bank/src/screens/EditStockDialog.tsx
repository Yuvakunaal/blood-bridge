import { formatGroup } from "@bb/blood-rules";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldError,
  FieldHint,
  Input,
  Label,
  formatDate,
  toast,
} from "@bb/ui";
import { Calendar, Save } from "lucide-react";
import { useId, useState, type FormEvent } from "react";
import type { ApiStockRow } from "../bank/api.js";
import { bank } from "../bank.js";
import { BANK } from "../sites.js";

/** Today's date in this browser, as YYYY-MM-DD, the earliest expiry staff can enter. */
function today() {
  const at = new Date();
  return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * Staff change one group's units and earliest expiry. The bank's server checks the
 * values and the stock version, so two staff can't overwrite each other unseen.
 */
export function EditStockDialog({
  row,
  onClose,
}: {
  row: ApiStockRow | null;
  onClose: () => void;
}) {
  // A new form for each row opened, so it starts from that row's figures.
  if (!row) return null;
  return <EditStockForm key={row.group} row={row} onClose={onClose} />;
}

function EditStockForm({ row, onClose }: { row: ApiStockRow; onClose: () => void }) {
  const id = useId();
  const [units, setUnits] = useState(String(row.units));
  const [expiry, setExpiry] = useState(row.earliestExpiry ?? "");
  const [error, setError] = useState<{ text: string; field?: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const group = formatGroup(row.group);
  const count = Number(units);
  const none = units.trim() !== "" && count === 0;

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{1,3}$/.test(units.trim())) {
      setError({
        text: "Enter the units in stock as a whole number from 0 to 999.",
        field: "units",
      });
      return;
    }
    if (!none && !expiry) {
      setError({ text: "Enter the earliest expiry date of these units.", field: "earliestExpiry" });
      return;
    }
    setSaving(true);
    const saved = await bank.editStock(row.group, {
      units: count,
      earliestExpiry: none ? null : expiry,
    });
    setSaving(false);
    if (!saved.ok) {
      setError({ text: saved.reason, ...(saved.field ? { field: saved.field } : {}) });
      return;
    }
    toast.success(`${group} stock saved`, {
      description: none
        ? `No ${group} units in stock. Blood Bridge sees this on its next stock read.`
        : `${count} ${count === 1 ? "unit" : "units"}, earliest expiry ${formatDate(expiry)}. Blood Bridge sees this on its next stock read.`,
    });
    onClose();
  };

  const unitsError = error && (error.field === "units" || !error.field) ? error.text : null;
  const expiryError = error?.field === "earliestExpiry" ? error.text : null;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent aria-describedby={`${id}-description`}>
        <DialogHeader>
          <DialogTitle>Edit {group} stock</DialogTitle>
          <DialogDescription id={`${id}-description`}>
            Set the units of {group} red cells in stock at {BANK.name} and the earliest expiry.
            Units held by pending holds stay in stock until staff approve them.
          </DialogDescription>
        </DialogHeader>
        <form
          id={`${id}-form`}
          onSubmit={(e) => void save(e)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-units`}>Units in stock</Label>
            <Input
              id={`${id}-units`}
              inputMode="numeric"
              className="num w-28"
              value={units}
              onChange={(e) => setUnits(e.target.value)}
              aria-invalid={unitsError ? true : undefined}
              aria-describedby={unitsError ? `${id}-units-error` : `${id}-units-hint`}
              autoFocus
            />
            {unitsError ? (
              <FieldError id={`${id}-units-error`}>{unitsError}</FieldError>
            ) : (
              <FieldHint id={`${id}-units-hint`}>
                Now {row.units}
                {row.held ? `, ${row.held} held by pending holds` : ""}.
              </FieldHint>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`${id}-expiry`}>Earliest expiry</Label>
            <Input
              id={`${id}-expiry`}
              type="date"
              icon={Calendar}
              className="num w-44"
              min={today()}
              value={none ? "" : expiry}
              disabled={none}
              onChange={(e) => setExpiry(e.target.value)}
              aria-invalid={expiryError ? true : undefined}
              aria-describedby={expiryError ? `${id}-expiry-error` : `${id}-expiry-hint`}
            />
            {expiryError ? (
              <FieldError id={`${id}-expiry-error`}>{expiryError}</FieldError>
            ) : (
              <FieldHint id={`${id}-expiry-hint`}>
                {none ? "No units, so no expiry." : "The date the first of these units expires."}
              </FieldHint>
            )}
          </div>
        </form>
        <DialogFooter>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" icon={Save} type="submit" form={`${id}-form`} disabled={saving}>
            {saving ? "Saving…" : "Save stock"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
