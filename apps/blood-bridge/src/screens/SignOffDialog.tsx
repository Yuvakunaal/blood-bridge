import { formatGroup } from "@bb/blood-rules";
import type { DeskRequest } from "@bb/schemas";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  StatusBadge,
} from "@bb/ui";
import { closeActivity } from "@bb/agent-kit";
import { Lock } from "lucide-react";
import { useLayoutEffect } from "react";
import { conversation } from "../desk/conversation.js";

export interface SignOffDialogProps {
  open: boolean;
  request: DeskRequest | null;
  onConfirm: () => void;
  /**
   * The exact call when the assistant asks: action, origin and arguments (spec 3.1: show
   * the destination and arguments before an irreversible action).
   */
  technical?: string | undefined;
  /** Called with false when the doctor keeps editing, presses Escape or clicks outside. */
  onOpenChange: (open: boolean) => void;
}

/**
 * The confirmation before sign-off. The page's own Sign off button and, from step 6, the
 * agent's sign_off_request action both open this same dialog, and only its confirm
 * button signs off.
 */
export function SignOffDialog({
  open,
  request,
  onConfirm,
  onOpenChange,
  technical,
}: SignOffDialogProps) {
  const shown = open && request !== null;
  // The Activity drawer is modal: left open, its backdrop takes the click meant for
  // "Sign off request" and cancels sign-off. Close it before this dialog shows.
  useLayoutEffect(() => {
    if (shown) closeActivity();
  }, [shown]);
  return (
    <Dialog open={shown} onOpenChange={onOpenChange}>
      <DialogContent showClose={false} aria-describedby="sign-off-description">
        <DialogHeader>
          <DialogTitle>Sign off this request?</DialogTitle>
          <DialogDescription id="sign-off-description">
            After sign-off, the blood group and number of units are locked, and blood banks can be
            contacted. This cannot be undone.
          </DialogDescription>
        </DialogHeader>
        {request ? (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-1.5 rounded-md border border-line bg-subtle px-4 py-3">
            <dt className="text-muted">Patient group</dt>
            <dd className="num text-lg font-semibold">{formatGroup(request.recipient)}</dd>
            <dt className="text-muted">Units</dt>
            <dd className="num">{request.units}</dd>
            <dt className="text-muted">Component</dt>
            <dd>Red cells</dd>
            <dt className="text-muted">Needed by</dt>
            <dd className="num">{conversation.when(request.neededBy)}</dd>
            <dt className="text-muted">Urgency</dt>
            <dd>
              <StatusBadge status={request.urgency} />
            </dd>
          </dl>
        ) : null}
        <p className="text-sm text-muted">
          Patient name and record number stay on this page. Banks never see them.
        </p>
        {technical ? (
          <details className="rounded-md border border-line px-3 py-2 text-sm">
            <summary className="cursor-pointer text-muted">
              Technical details: the assistant's request
            </summary>
            <pre className="num mt-2 overflow-x-auto text-xs whitespace-pre-wrap">{technical}</pre>
          </details>
        ) : null}
        <DialogFooter>
          <Button onClick={() => onOpenChange(false)}>Keep editing</Button>
          <Button variant="primary" icon={Lock} onClick={onConfirm}>
            Sign off request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
