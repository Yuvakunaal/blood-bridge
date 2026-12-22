import {
  BLOOD_GROUPS,
  donorsFor,
  formatGroup,
  withArticle,
  type BloodGroup,
} from "@bb/blood-rules";
import { Badge, EmptyState, Icon, Panel, cn } from "@bb/ui";
import { CircleCheck, CircleSlash, CodeXml, Droplets, ShieldCheck } from "lucide-react";
import { Fragment } from "react";

const ORDINALS = [
  "Own group",
  "1st substitute",
  "2nd substitute",
  "3rd substitute",
  "4th substitute",
  "5th substitute",
  "6th substitute",
  "7th substitute",
];

export interface CompatibilityViewProps {
  /** The signed-off or drafted group, or the one picked in the form. */
  recipient: BloodGroup | null;
  /** True while the group is only picked in the form, not saved. */
  preview: boolean;
}

/**
 * Which donor groups this patient can receive, in order of preference, straight from
 * @bb/blood-rules, so judges see the rules at work (docs/design.md, What creates the wow).
 */
export function CompatibilityView({ recipient, preview }: CompatibilityViewProps) {
  return (
    <Panel
      title="Compatible donor groups"
      icon={ShieldCheck}
      mobileSummary={!recipient && "Donor groups · Choose a blood group"}
      badges={
        <Badge tone="neutral" icon={CodeXml}>
          Checked by code, not by the AI model
        </Badge>
      }
    >
      {recipient ? <Grid recipient={recipient} preview={preview} /> : <NoGroup />}
    </Panel>
  );
}

function NoGroup() {
  return (
    <EmptyState
      icon={Droplets}
      title="No blood group chosen"
      description="Choose the patient's blood group in the form to see which donor groups are allowed, and in what order."
      className="py-4"
    />
  );
}

function Grid({ recipient, preview }: { recipient: BloodGroup; preview: boolean }) {
  const donors = donorsFor(recipient);
  const rhNegative = recipient.endsWith("-");
  // Allowed donors first, most preferred first, then the groups this patient cannot take.
  const shown = [...donors, ...BLOOD_GROUPS.filter((g) => !donors.includes(g))];
  const article = withArticle(recipient).startsWith("an ") ? "An" : "A";
  return (
    <div className="flex flex-col gap-3">
      <p className="text-base">
        {article} <span className="num font-semibold">{formatGroup(recipient)}</span> patient can
        receive red cells {donors.length === 1 ? "only from " : "from "}
        {donors.map((donor, i) => (
          // Only the groups are monospaced: a comma in that font reads as " ,".
          <Fragment key={donor}>
            {i === 0 ? null : i === donors.length - 1 ? " and " : ", "}
            <span className="num font-semibold">{formatGroup(donor)}</span>
          </Fragment>
        ))}
        {donors.length === 1 ? "." : ", in that order."}
        {rhNegative ? " Rh-negative patients get Rh-negative units only." : null}
        {preview ? <span className="text-muted"> Not saved yet.</span> : null}
      </p>
      <ol
        className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 xl:grid-cols-8"
        aria-label={`Donor groups for ${withArticle(recipient)} patient, most preferred first`}
      >
        {shown.map((donor) => {
          const index = donors.indexOf(donor);
          const allowed = index >= 0;
          return (
            <li
              key={donor}
              className={cn(
                "flex flex-col gap-0.5 rounded-md border px-2.5 py-2",
                index === 0 && "border-available-line bg-available-bg",
                index > 0 && "border-line bg-surface",
                !allowed && "border-none-line bg-none-bg",
              )}
            >
              <span className={cn("num text-lg font-semibold", !allowed && "text-muted")}>
                {formatGroup(donor)}
              </span>
              <span
                className={cn(
                  "flex items-center gap-1 text-xs",
                  allowed ? "text-available" : "text-none",
                )}
              >
                <Icon icon={allowed ? CircleCheck : CircleSlash} className="size-3.5" />
                {allowed ? ORDINALS[index] : "Not allowed"}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
