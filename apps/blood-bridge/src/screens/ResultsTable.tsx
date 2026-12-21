import { formatGroup, type ExcludedOffer, type RankedOffer } from "@bb/blood-rules";
import {
  Badge,
  Button,
  EmptyState,
  Icon,
  Panel,
  RelativeTime,
  StatusBadge,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  formatDate,
  formatDateTime,
  toast,
  useNow,
} from "@bb/ui";
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from "@tanstack/react-table";
import { Ban, FlaskConical, Inbox, ListOrdered, Lock } from "lucide-react";
import { useMemo } from "react";
import { useStore } from "zustand";
import { desk, type DeskHold } from "../desk/store.js";
import { comparison } from "../desk/comparison.js";
import { BankComparison } from "./BankComparison.js";
import { sampleOffers } from "../sample/offers.js";

const column = createColumnHelper<RankedOffer>();

interface ColumnMeta {
  numeric?: boolean;
  wrap?: boolean;
}

function metaOf(meta: unknown): ColumnMeta {
  return (meta as ColumnMeta | undefined) ?? {};
}

/** The reason an offer was left out, as staff read it. */
function exclusionText(e: ExcludedOffer): string {
  if (e.code === "expires_before_needed") {
    return `Earliest unit expires ${formatDateTime(e.offer.earliestExpiry)}, before it is needed.`;
  }
  return e.reason;
}

/** Columns per docs/design.md: bank, group, units, expiry, travel time, last updated, and why. */
function columns(requested: number, now: Date, hold: DeskHold | null) {
  return [
    column.accessor("rank", {
      header: "#",
      cell: (c) => <span className="num font-semibold">{c.getValue()}</span>,
      meta: { numeric: true },
    }),
    column.accessor((r) => r.offer.bankName, {
      id: "bank",
      header: "Blood bank",
      cell: (c) => <span className="font-medium">{c.getValue()}</span>,
      meta: { wrap: true },
    }),
    column.accessor((r) => r.offer.group, {
      id: "group",
      header: "Group",
      cell: (c) => (
        <span className="flex items-center gap-2">
          <span className="num font-semibold">{formatGroup(c.getValue())}</span>
          {c.row.original.exactMatch ? (
            <Badge tone="available">Exact</Badge>
          ) : (
            <Badge tone="neutral">Substitute {c.row.original.preference}</Badge>
          )}
        </span>
      ),
    }),
    column.accessor((r) => r.offer.unitsAvailable, {
      id: "units",
      // The bank's figure when it offered, not live stock: an approval since then has
      // taken units, so the bank's own board can show fewer now.
      header: "Units at time of offer",
      cell: (c) => {
        const { offer, coversAll } = c.row.original;
        const reserved =
          hold?.bankId === offer.bankId
            ? (hold.lines ?? [hold]).find((l) => l.status === "approved" && l.group === offer.group)
            : undefined;
        return (
          <span className="inline-flex flex-col items-end gap-1">
            <span className="text-sm text-muted">
              <span className="num">{c.getValue()}</span> offered
            </span>
            {reserved ? (
              <span className="text-available">
                <span className="num">{reserved.units}</span> reserved
              </span>
            ) : (
              <span className="inline-flex items-center gap-2">
                {coversAll ? null : <Badge tone="low">Partial</Badge>}
                <span className="num">
                  {Math.min(c.getValue(), requested)} of {requested}
                </span>
              </span>
            )}
          </span>
        );
      },
      meta: { numeric: true },
    }),
    column.accessor((r) => r.offer.earliestExpiry, {
      id: "expiry",
      header: "Earliest expiry",
      cell: (c) => <span className="num">{formatDate(c.getValue())}</span>,
    }),
    column.accessor((r) => r.offer.travelMinutes, {
      id: "travel",
      header: "Travel",
      cell: (c) => <span className="num">{c.getValue()} min</span>,
      meta: { numeric: true },
    }),
    column.accessor((r) => r.offer.updatedAt, {
      id: "updated",
      header: "Updated",
      cell: (c) =>
        c.row.original.stale ? (
          <StatusBadge status="stale" label={`${c.row.original.minutesSinceUpdate} min ago`} />
        ) : (
          <RelativeTime value={c.getValue()} now={now} />
        ),
    }),
    column.accessor(
      (r) =>
        r.aboveNext?.text ??
        [
          r.exactMatch ? "Exact group" : "Compatible substitute",
          r.coversAll ? "can supply all units" : "partial supply",
          r.stale ? "stock may be out of date" : "fresh stock",
        ].join(", ") + ".",
      {
        id: "why",
        header: "Why this place",
        cell: (c) => <span className="text-sm text-muted">{c.getValue()}</span>,
        meta: { wrap: true },
      },
    ),
  ];
}

/**
 * The results board: offers ranked by code (docs/blood_bridge.md, section 10.3), with the
 * offers code excluded and why. Without the assistant, sample offers show how it works.
 */
export function ResultsTable() {
  const state = useStore(desk.store);
  const search = useStore(comparison.board, (s) => s.value);
  const now = useNow();
  // Ranking is cheap and pure: recompute on every change and every clock tick.
  if (search && state.reference === search.reference) return <BankComparison state={search} />;
  const result = desk.rankOffers();

  const signedOff = state.status === "signed_off";
  const ranked = result.ok ? result.ranked : [];
  const excluded = result.ok ? result.excluded : [];
  const hasSample = state.offers.some((o) => o.bankId === "riverside" || o.bankId === "hillview");

  const addSample = () => {
    if (!state.request) return;
    const refused: string[] = [];
    for (const offer of sampleOffers(state.request, new Date())) {
      const recorded = desk.recordOffer(offer);
      if (!recorded.ok) refused.push(`${offer.bankName}: ${recorded.reason}`);
    }
    if (refused.length) {
      toast.warning("Code refused a sample offer", { description: refused.join(" ") });
    } else {
      toast.success("Sample offers added");
    }
  };

  return (
    <Panel
      title="Offers from blood banks"
      mobileSummary={
        !signedOff
          ? "Offers · Sign off the request first"
          : !ranked.length &&
            !excluded.length && (
              <>
                <span>No offers yet</span>
                {desk.inDemo() ? (
                  "· Ask banks in the assistant"
                ) : (
                  <Button
                    className="ml-auto"
                    size="sm"
                    variant="secondary"
                    icon={FlaskConical}
                    onClick={addSample}
                  >
                    Add sample offers
                  </Button>
                )}
              </>
            )
      }
      icon={ListOrdered}
      badges={
        hasSample ? (
          <Badge tone="low" icon={FlaskConical}>
            Sample offers, not from a live bank
          </Badge>
        ) : null
      }
      actions={
        !desk.inDemo() && signedOff && state.offers.length === 0 ? (
          <Button size="sm" variant="secondary" icon={FlaskConical} onClick={addSample}>
            Add sample offers (no AI)
          </Button>
        ) : null
      }
      bodyClassName="p-0"
    >
      {!signedOff ? (
        <EmptyState
          icon={Lock}
          title="Sign off the request first"
          description="Blood banks are contacted only after a doctor signs off the request."
        />
      ) : ranked.length === 0 && excluded.length === 0 ? (
        <EmptyState
          icon={Inbox}
          title="No offers yet"
          description={
            desk.inDemo()
              ? "Select Ask Northgate in the assistant, then review the consent card."
              : "The assistant asks each bank after you approve contact. Without the assistant, add sample offers to see how ranking works."
          }
          action={
            !desk.inDemo() && (
              <Button variant="secondary" icon={FlaskConical} onClick={addSample}>
                Add sample offers (no AI)
              </Button>
            )
          }
        />
      ) : (
        <>
          <RankedTable ranked={ranked} requested={state.request!.units} now={now} />
          <Excluded excluded={excluded} />
        </>
      )}
    </Panel>
  );
}

function RankedTable({
  ranked,
  requested,
  now,
}: {
  ranked: RankedOffer[];
  requested: number;
  now: Date;
}) {
  const hold = useStore(desk.store, (s) => s.hold);
  const tableColumns = useMemo(() => columns(requested, now, hold), [requested, now, hold]);
  const table = useReactTable({
    data: ranked,
    columns: tableColumns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (r) => `${r.offer.bankId}:${r.offer.group}`,
  });

  if (ranked.length === 0) {
    return (
      <EmptyState
        icon={Ban}
        title="No usable offers"
        description="Every offer was excluded by code. See the reasons below, and contact the banks directly."
      />
    );
  }

  return (
    <Table>
      <TableCaption className="caption-bottom px-4 pb-3 text-left">
        Ranked by code: exact group first, then substitutes in table order, a bank that can supply
        every unit, up-to-date stock before stock that may be out of date, shorter travel, sooner
        expiry, then the most recent update.
      </TableCaption>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id} className="hover:bg-transparent">
            {group.headers.map((header) => (
              <TableHead
                key={header.id}
                numeric={metaOf(header.column.columnDef.meta).numeric ?? false}
              >
                {flexRender(header.column.columnDef.header, header.getContext())}
              </TableHead>
            ))}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.map((row) => (
          // Rows are keyed by bank and group, so a row mounts, and its highlight plays once, only
          // when that offer first arrives.
          <TableRow
            key={row.id}
            changed
            className={row.index === 0 ? "bg-available-bg/40" : undefined}
          >
            {row.getVisibleCells().map((cell) => (
              <TableCell
                key={cell.id}
                numeric={metaOf(cell.column.columnDef.meta).numeric ?? false}
                wrap={metaOf(cell.column.columnDef.meta).wrap ?? false}
              >
                {flexRender(cell.column.columnDef.cell, cell.getContext())}
              </TableCell>
            ))}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function Excluded({ excluded }: { excluded: ExcludedOffer[] }) {
  if (excluded.length === 0) return null;
  return (
    <div className="border-t border-line px-4 py-3">
      <h3 className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
        <Icon icon={Ban} className="text-muted" />
        Excluded by code
      </h3>
      <ul className="flex flex-col gap-1 text-sm">
        {excluded.map((e) => (
          <li key={`${e.offer.bankId}:${e.offer.group}`} className="flex flex-wrap gap-x-2">
            <span className="font-medium">{e.offer.bankName}</span>
            <span className="num">{formatGroup(e.offer.group)}</span>
            <span className="text-muted">{exclusionText(e)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
