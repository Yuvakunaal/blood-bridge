import { resetChatContext } from "@bb/agent-kit";
import {
  BLOOD_GROUPS,
  MAX_UNITS,
  formatFromNow,
  formatGroup,
  type BloodGroup,
} from "@bb/blood-rules";
import { URGENCIES, type DeskRequest } from "@bb/schemas";
import {
  Button,
  EmptyState,
  FieldError,
  FieldHint,
  Icon,
  Input,
  Label,
  Panel,
  useNow,
  SegmentedRadio,
  Select,
  StatusBadge,
  formatClock,
  formatDateTime,
  toast,
} from "@bb/ui";
import { zodResolver } from "@hookform/resolvers/zod";
import { formatISO } from "date-fns";
import {
  Calendar,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  ClipboardList,
  Clock,
  FilePlus,
  Lock,
  LockKeyhole,
  Save,
  OctagonExclamationPoint,
  TriangleExclamationPoint,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm, useWatch, type FieldPath } from "react-hook-form";
import { useStore } from "zustand";
import { z } from "zod";
import { conversation } from "../desk/conversation.js";
import { patientPrivate } from "../desk/private.js";
import { desk, reservationLabel, type DeskProblem } from "../desk/store.js";
import { SignOffDialog } from "./SignOffDialog.js";

const FormSchema = z.object({
  patientName: z.string().trim().max(80, "Use at most 80 characters."),
  mrn: z.string().trim().max(80, "Use at most 80 characters."),
  group: z.enum(BLOOD_GROUPS, { error: "Choose the patient's blood group." }),
  units: z
    .number({ error: `Enter the number of units, from 1 to ${MAX_UNITS}.` })
    .int("Enter a whole number of units.")
    .min(1, `Enter the number of units, from 1 to ${MAX_UNITS}.`)
    .max(MAX_UNITS, `More than ${MAX_UNITS} units: please call the blood banks directly.`),
  neededDate: z.string().min(1, "Enter the date the units are needed."),
  neededTime: z.string().min(1, "Enter the time the units are needed."),
  urgency: z.enum(URGENCIES, { error: "Choose how urgent the request is." }),
});

type FormValues = z.infer<typeof FormSchema>;

const URGENCY_OPTIONS = [
  { value: "routine", label: "Routine", icon: Clock },
  { value: "urgent", label: "Urgent", icon: TriangleExclamationPoint },
  { value: "emergency", label: "Emergency", icon: OctagonExclamationPoint },
] as const;

/** Map a desk refusal back to the form field it is about. */
const FIELD_OF: Record<DeskProblem["field"], FieldPath<FormValues>> = {
  group: "group",
  units: "units",
  component: "group",
  neededBy: "neededTime",
  urgency: "urgency",
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Today's date and a time two hours ahead, rounded up to the half hour, in local time. */
function defaultNeededBy(now = new Date()): { neededDate: string; neededTime: string } {
  const at = new Date(now.getTime() + 2 * 3_600_000);
  at.setMinutes(at.getMinutes() <= 30 ? 30 : 60, 0, 0);
  return {
    neededDate: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    neededTime: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  };
}

function valuesFor(request: DeskRequest | null): Partial<FormValues> {
  const patient = patientPrivate.get();
  if (!request) {
    // No group chosen: the select shows "Choose group" (its empty option).
    return {
      patientName: "",
      mrn: "",
      group: "" as FormValues["group"],
      units: 2,
      urgency: "urgent",
      ...defaultNeededBy(),
    };
  }
  const at = new Date(request.neededBy);
  return {
    patientName: patient?.name ?? "",
    mrn: patient?.mrn ?? "",
    group: request.recipient,
    units: request.units,
    urgency: request.urgency,
    neededDate: `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`,
    neededTime: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
  };
}

export interface RequestPanelProps {
  /** The group picked in the form, so the compatibility view can follow it before saving. */
  onGroupChange: (group: BloodGroup | null) => void;
}

/** The request form, the request as recorded, and sign-off. Works with no assistant. */
export function RequestPanel({ onGroupChange }: RequestPanelProps) {
  const state = useStore(desk.store);
  const reservation = reservationLabel(state);
  // Values understood in the chat but not saved: New request clears them too.
  const unsaved = useStore(conversation.store, (s) => s.pending !== null || s.question !== null);
  const [confirming, setConfirming] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const locked = state.status === "signed_off";

  const form = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: valuesFor(state.request),
    // Errors appear only after the first Save attempt, then update as the coordinator fixes them.
    mode: "onSubmit",
    reValidateMode: "onChange",
  });
  const { register, handleSubmit, formState, setError, reset, control } = form;
  // New chat discards unsaved form edits, preserving only the recorded request.
  useEffect(
    () =>
      conversation.store.subscribe((next, before) => {
        if (next.chatReset !== before.chatReset) reset(valuesFor(desk.store.getState().request));
      }),
    [reset],
  );
  const errors = formState.errors;
  // Subscribe to dirty fields so reset preserves edits made while a turn runs.
  void formState.dirtyFields;
  // The chat cancelled the request or started over: clear the form and the patient
  // details too, since the next request is a new patient.
  const hadRequest = useRef(state.request !== null);
  useEffect(() => {
    if (state.request) {
      hadRequest.current = true;
      return;
    }
    if (!hadRequest.current) return;
    hadRequest.current = false;
    patientPrivate.clear();
    reset(valuesFor(null));
    onGroupChange(null);
  }, [state.request, reset, onGroupChange]);
  useEffect(() => {
    if (!state.request) return;
    const values = {
      ...valuesFor(state.request),
      patientName: form.getValues("patientName"),
      mrn: form.getValues("mrn"),
    };
    if (!form.getValues("group"))
      form.resetField("group", { defaultValue: state.request.recipient });
    reset(values, { keepDirtyValues: !locked });
  }, [form, reset, state.request, locked]);

  const watchedGroup = useWatch({ control, name: "group" });
  useEffect(() => {
    onGroupChange((watchedGroup as BloodGroup | undefined) ?? null);
  }, [watchedGroup, onGroupChange]);

  const onSubmit = handleSubmit((values) => {
    const at = new Date(`${values.neededDate}T${values.neededTime}`);
    const result = desk.draftRequest({
      group: values.group,
      units: values.units,
      neededBy: Number.isNaN(at.getTime()) ? values.neededTime : formatISO(at),
      urgency: values.urgency,
    });
    if (!result.ok) {
      for (const problem of result.problems ?? []) {
        setError(FIELD_OF[problem.field], { message: `${problem.reason} ${problem.question}` });
      }
      if (!result.problems?.length)
        toast.error("The request was not saved.", { description: result.reason });
      return;
    }
    patientPrivate.set({ name: values.patientName, mrn: values.mrn });
    reset(values);
    toast.success(state.request ? "Request updated" : "Request saved", {
      description: "Check the read-back, then a doctor signs it off.",
    });
  });

  const openSignOff = () => {
    const check = desk.checkSignOff(state.version);
    if (!check.ok) {
      toast.error("Sign-off is not possible yet.", { description: check.reason });
      return;
    }
    setConfirming(true);
  };

  const confirmSignOff = () => {
    const result = desk.signOff(state.version);
    setConfirming(false);
    if (!result.ok) {
      toast.error("The request was not signed off.", { description: result.reason });
      return;
    }
    toast.success("Request signed off", {
      description: "Group and units are locked. Banks can now be contacted.",
    });
  };

  const startNew = () => {
    resetChatContext();
    setExpanded(false);
    desk.newRequest();
    conversation.clear();
    patientPrivate.clear();
    reset(valuesFor(null));
    onGroupChange(null);
  };

  const describe = (field: keyof FormValues, hint?: boolean) =>
    [errors[field] ? `${field}-error` : null, hint ? `${field}-hint` : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <Panel
      title="Blood request"
      mobileExpanded={expanded}
      mobileSummary={
        locked &&
        state.request && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
            className="flex min-h-8 flex-1 items-center gap-2 font-medium"
          >
            {state.request.units} × {formatGroup(state.request.recipient)} · Signed off
            <span className="ml-auto text-muted">{expanded ? "Collapse" : "Details"}</span>
            <Icon icon={expanded ? ChevronUp : ChevronDown} />
          </button>
        )
      }
      icon={ClipboardList}
      badges={
        state.request ? (
          <>
            <StatusBadge status={locked ? "signed_off" : "draft"} />
            {reservation && <StatusBadge status="approved" label={reservation} />}
          </>
        ) : null
      }
      actions={
        state.status !== "empty" || unsaved ? (
          <Button size="sm" icon={FilePlus} onClick={startNew}>
            New request
          </Button>
        ) : null
      }
      bodyClassName="grid gap-6 p-0 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:gap-0"
    >
      {!state.request && !unsaved && !desk.inDemo() && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 md:col-span-2">
          <span className="text-sm text-muted">Fill an example</span>
          {(["O-", "A+", "B-"] as const).map((group) => (
            <Button
              key={group}
              size="sm"
              icon={ClipboardPaste}
              className="num"
              onClick={() => {
                const by = new Date(Date.now() + 3 * 3_600_000);
                const edit = { shouldDirty: true, shouldValidate: true };
                form.setValue("group", group, edit);
                form.setValue("units", 4, edit);
                form.setValue("urgency", "urgent", edit);
                form.setValue("neededDate", formatISO(by, { representation: "date" }), edit);
                form.setValue("neededTime", pad(by.getHours()) + ":" + pad(by.getMinutes()), edit);
                form.setFocus("group");
              }}
            >
              4 units {formatGroup(group)} · 3 h
            </Button>
          ))}
        </div>
      )}
      <form
        noValidate
        onSubmit={onSubmit}
        className="p-4 md:border-r md:border-line"
        aria-label="Blood request form"
      >
        <fieldset disabled={locked} className="flex flex-col gap-4">
          <legend className="sr-only">Request details</legend>

          {/* No inset box: every field's left edge lines up with the rest of the form. */}
          <div className="flex flex-col gap-2 border-b border-line pb-4">
            <p className="flex items-center gap-1.5 text-sm font-medium">
              <Icon icon={LockKeyhole} className="text-muted" />
              Patient, private to this page
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="patientName">Patient name</Label>
                <Input
                  id="patientName"
                  autoComplete="off"
                  aria-invalid={!!errors.patientName}
                  aria-describedby={describe("patientName")}
                  {...register("patientName")}
                />
                <FieldError id="patientName-error">{errors.patientName?.message}</FieldError>
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="mrn">Hospital record number</Label>
                <Input
                  id="mrn"
                  autoComplete="off"
                  className="num"
                  aria-invalid={!!errors.mrn}
                  aria-describedby={describe("mrn")}
                  {...register("mrn")}
                />
                <FieldError id="mrn-error">{errors.mrn?.message}</FieldError>
              </div>
            </div>
            <FieldHint>Optional. Kept in this tab only and never sent to a blood bank.</FieldHint>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="group">Patient blood group</Label>
              <Select
                id="group"
                // The placeholder in the normal font; only a chosen group in mono.
                className={watchedGroup ? "num" : "text-muted"}
                aria-invalid={!!errors.group}
                aria-describedby={describe("group")}
                defaultValue=""
                {...register("group")}
              >
                <option value="" disabled>
                  Choose group
                </option>
                {BLOOD_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {formatGroup(g)}
                  </option>
                ))}
              </Select>
              <FieldError id="group-error">{errors.group?.message}</FieldError>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="units">Units of red cells</Label>
              <Input
                id="units"
                type="number"
                inputMode="numeric"
                min={1}
                max={MAX_UNITS}
                step={1}
                className="num"
                aria-invalid={!!errors.units}
                aria-describedby={describe("units", true)}
                {...register("units", { valueAsNumber: true })}
              />
              <FieldHint id="units-hint">Red cells only. Up to {MAX_UNITS} units.</FieldHint>
              <FieldError id="units-error">{errors.units?.message}</FieldError>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="neededDate">Needed by date</Label>
              <Input
                id="neededDate"
                type="date"
                icon={Calendar}
                className="num"
                aria-invalid={!!errors.neededDate}
                aria-describedby={describe("neededDate")}
                {...register("neededDate")}
              />
              <FieldError id="neededDate-error">{errors.neededDate?.message}</FieldError>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="neededTime">Needed by time</Label>
              <Input
                id="neededTime"
                type="time"
                icon={Clock}
                className="num"
                aria-invalid={!!errors.neededTime}
                aria-describedby={describe("neededTime")}
                {...register("neededTime")}
              />
              <FieldError id="neededTime-error">{errors.neededTime?.message}</FieldError>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <SegmentedRadio
              legend="Urgency"
              options={URGENCY_OPTIONS}
              inputProps={register("urgency")}
              invalid={!!errors.urgency}
              {...(errors.urgency ? { describedBy: "urgency-error" } : {})}
            />
            <FieldError id="urgency-error">{errors.urgency?.message}</FieldError>
          </div>

          {!locked ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="submit" variant={state.request ? "secondary" : "primary"} icon={Save}>
                {state.request ? "Save changes" : "Save request"}
              </Button>
              {(formState.isDirty || (!state.request && watchedGroup)) && (
                <span role="status" className="text-sm font-medium">
                  Not saved yet
                </span>
              )}
            </div>
          ) : null}
        </fieldset>
      </form>

      <div
        className={
          state.request
            ? "flex flex-col gap-3 border-t border-line p-4 md:border-t-0"
            : "hidden md:flex md:flex-col md:gap-3 md:p-4"
        }
        aria-live="polite"
      >
        <h3 className="text-sm font-medium text-muted">Request as recorded</h3>
        {state.request ? (
          <>
            <dl className="grid grid-cols-[max-content_1fr] items-baseline gap-x-6 gap-y-2">
              <dt className="text-muted">Patient group</dt>
              <dd className="num text-lg font-semibold">{formatGroup(state.request.recipient)}</dd>
              <dt className="text-muted">Units</dt>
              <dd className="num">{state.request.units}</dd>
              <dt className="text-muted">Component</dt>
              <dd>Red cells</dd>
              <dt className="text-muted">Needed by</dt>
              <dd className="flex flex-wrap items-baseline gap-x-2">
                <span className="num">{formatDateTime(state.request.neededBy)}</span>
                <DeadlineCountdown value={state.request.neededBy} />
              </dd>
              <dt className="text-muted">Urgency</dt>
              <dd>
                <StatusBadge status={state.request.urgency} />
              </dd>
              <dt className="text-muted">Patient</dt>
              <dd className="flex items-center gap-1.5 text-sm">
                <Icon icon={Lock} className="text-muted" />
                <PatientLine />
              </dd>
              <dt className="text-muted">Version</dt>
              <dd className="num text-sm text-muted">v{state.revision}</dd>
              {state.reference ? (
                <>
                  <dt className="text-muted">Reference</dt>
                  <dd className="num text-sm">{state.reference}</dd>
                </>
              ) : null}
            </dl>
            {locked ? (
              <p className="flex items-start gap-1.5 rounded-md border border-available-line bg-available-bg px-3 py-2 text-sm text-available">
                <Icon icon={Lock} className="mt-px" />
                <span>
                  Signed off at <span className="num">{formatClock(state.signedOffAt!)}</span>.
                  Start a new request to change the group or units.
                </span>
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                <p className="text-sm text-muted">
                  A doctor checks this read-back and signs it off. Banks are contacted only after
                  sign-off.
                </p>
                <div>
                  <Button variant="primary" icon={Lock} onClick={openSignOff}>
                    Sign off request
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          <EmptyState
            icon={ClipboardList}
            title="No request yet"
            description="Fill in the form and save it. The request appears here exactly as banks will see it, without patient details."
          />
        )}
      </div>

      {!state.request && (
        <p className="border-t border-line px-4 py-3 text-sm text-muted md:hidden">
          No request yet · Save to review and sign off
        </p>
      )}
      <SignOffDialog
        open={confirming}
        request={state.request}
        onConfirm={confirmSignOff}
        onOpenChange={(open) => setConfirming(open)}
      />
    </Panel>
  );
}

function DeadlineCountdown({ value }: { value: string }) {
  const now = useNow();
  return (
    <time dateTime={value} title={formatDateTime(value)} className="num text-sm text-muted">
      {formatFromNow(new Date(value), now)}
    </time>
  );
}

/** The private patient line. It never reads the desk store. */
function PatientLine() {
  useStore(desk.store, (s) => s.version);
  const patient = patientPrivate.get();
  if (!patient) return <span className="text-muted">Not entered</span>;
  return (
    <span>
      {patient.name || "Name not entered"}
      {patient.mrn ? <span className="num text-muted"> · {patient.mrn}</span> : null}
      <span className="text-muted"> (this page only)</span>
    </span>
  );
}
