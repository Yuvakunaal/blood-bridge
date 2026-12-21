import {
  Button,
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@bb/ui";
import { useState } from "react";
import { pressedByPerson } from "../activation.js";
import { bank } from "../bank.js";

export function Refill() {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <section className="space-y-2 rounded-md border border-line bg-surface p-4 text-sm">
      <p>Sample data: refill stock to the starting levels</p>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button disabled={saving}>Refill sample stock</Button>
        </DialogTrigger>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Refill sample stock?</DialogTitle>
            <DialogDescription>
              This tops up low groups for everyone using this bank. Higher counts and all holds stay
              unchanged.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              disabled={saving}
              onClick={async (e) => {
                if (!pressedByPerson(e.nativeEvent) || saving) return;
                setSaving(true);
                setMessage("");
                const result = await bank.refill();
                if (result.ok) await bank.refreshStock();
                setMessage(
                  !result.ok
                    ? result.reason
                    : result.groups
                      ? "Sample stock refilled."
                      : "All groups are already at or above starting levels.",
                );
                setSaving(false);
                setOpen(false);
              }}
            >
              Confirm refill
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <p role="status">{message}</p>
    </section>
  );
}
