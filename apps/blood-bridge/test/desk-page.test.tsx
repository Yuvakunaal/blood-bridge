// @vitest-environment jsdom
import { TooltipProvider } from "@bb/ui";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { BANKS, originOf } from "../src/sites.js";
import { App } from "../src/App.js";
import { patientPrivate } from "../src/desk/private.js";
import { conversation } from "../src/desk/conversation.js";
import { desk } from "../src/desk/store.js";

/*
 * The whole desk works with no assistant: fill the form, read back, sign off in the
 * dialog, see the compatibility view, add sample offers and follow the timeline.
 */
describe("one role on this site", () => {
  it("links each staff page and fills examples without saving or changing private fields", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <App />
      </TooltipProvider>,
    );
    for (const bank of BANKS) {
      const link = screen.getByRole("link", { name: new RegExp(bank.name) });
      expect(link).toHaveAttribute("href", originOf(bank) + "/");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveTextContent(bank.travelMinutes + " min");
    }
    await user.type(screen.getByLabelText("Patient name"), "Sample");
    for (const group of ["O−", "A+", "B−"]) {
      await user.click(screen.getByRole("button", { name: "4 units " + group + " · 3 h" }));
      expect(screen.getByLabelText("Patient blood group")).toHaveValue(group.replace("−", "-"));
      expect(screen.getByLabelText("Units of red cells")).toHaveValue(4);
      expect(screen.getByLabelText("Patient name")).toHaveValue("Sample");
      expect(desk.getSnapshot().status).toBe("empty");
    }
  });

  it("the header has no link to the bank's staff page", () => {
    render(
      <TooltipProvider>
        <App />
      </TooltipProvider>,
    );
    const header = screen.getAllByRole("banner")[0]!;
    expect(within(header).getByText("Blood Bridge")).toBeInTheDocument();
    expect(within(header).getByText("Sundarpur City Hospital")).toBeInTheDocument();
    expect(within(header).getAllByRole("group")).toEqual([
      within(header).getByRole("group", { name: "Theme" }),
    ]);
    expect(
      within(header).queryByText(/Bank staff|Blood bank staff|Hospital coordinator/),
    ).toBeNull();
    expect(within(header).queryAllByRole("link")).toEqual([]);
  });
});

describe("hospital desk without the assistant", () => {
  it("New chat clears the unsaved form even without clicking New request", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <App />
      </TooltipProvider>,
    );
    const group = screen.getByLabelText("Patient blood group");
    await user.selectOptions(group, "O+");
    await user.click(screen.getByRole("radio", { name: "Routine" }));
    act(() => conversation.clear({ chat: true }));
    expect(group).toHaveValue("");
    expect(screen.queryByText("Not saved yet")).toBeNull();
    expect(screen.getByRole("radio", { name: "Routine" })).not.toBeChecked();
  });
  it("runs the full flow from an empty form to ranked offers", async () => {
    const user = userEvent.setup();
    render(
      <TooltipProvider>
        <App />
      </TooltipProvider>,
    );

    // No errors on load, or after leaving a field empty: only after the first Save attempt.
    expect(document.querySelectorAll('[id$="-error"]')).toHaveLength(0);
    await user.clear(screen.getByLabelText("Units of red cells"));
    await user.click(screen.getByLabelText("Patient name"));
    expect(screen.queryByText(/Enter the number of units/)).toBeNull();

    // An empty save shows the form's own errors and saves nothing.
    await user.click(screen.getByRole("button", { name: "Save request" }));
    expect(await screen.findByText(/Enter the number of units/)).toBeInTheDocument();
    expect(await screen.findByText("Choose the patient's blood group.")).toBeInTheDocument();
    expect(desk.getSnapshot().status).toBe("empty");

    // Fill and save.
    await user.type(screen.getByLabelText("Patient name"), "Asha Verma");
    await user.selectOptions(screen.getByLabelText("Patient blood group"), "A+");
    await user.type(screen.getByLabelText("Units of red cells"), "3");
    expect(screen.getByText("Not saved yet")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Emergency" }));
    expect(
      screen.getByRole("list", { name: /Donor groups for an A\+ patient/ }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save request" }));

    expect(screen.queryByText("Not saved yet")).toBeNull();
    expect(desk.getSnapshot()).toMatchObject({
      status: "draft",
      request: { recipient: "A+", units: 3, urgency: "emergency", component: "red_cells" },
    });
    expect(JSON.stringify(desk.getSnapshot())).not.toContain("Asha Verma");
    expect(patientPrivate.get()).toEqual({ name: "Asha Verma", mrn: "" });

    // The compatibility view lists allowed donors in preference order first.
    const donors = screen.getByRole("list", { name: /Donor groups for an A\+ patient/ });
    expect(
      within(donors)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual([
      "A+Own group",
      "A−1st substitute",
      "O+2nd substitute",
      "O−3rd substitute",
      "B−Not allowed",
      "B+Not allowed",
      "AB−Not allowed",
      "AB+Not allowed",
    ]);

    // Keep editing closes the dialog and changes nothing.
    await user.click(screen.getByRole("button", { name: "Sign off request" }));
    const dialog = await screen.findByRole("dialog", { name: "Sign off this request?" });
    expect(dialog).toHaveTextContent("A+");
    expect(dialog).toHaveTextContent("Emergency");
    await user.click(within(dialog).getByRole("button", { name: "Keep editing" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(desk.getSnapshot().status).toBe("draft");

    // Only the dialog's own button signs off.
    await user.click(screen.getByRole("button", { name: "Sign off request" }));
    const again = await screen.findByRole("dialog", { name: "Sign off this request?" });
    await user.click(within(again).getByRole("button", { name: "Sign off request" }));
    expect(desk.getSnapshot().status).toBe("signed_off");
    expect(screen.getByRole("group", { name: "Request details" })).toBeDisabled();

    // Sample offers fill the results table, ranked by code.
    await user.click(screen.getAllByRole("button", { name: "Add sample offers (no AI)" })[0]!);
    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows[0]).toHaveTextContent("A+");
    expect(rows[0]).toHaveTextContent("Exact");
    expect(screen.getByText("Excluded by code")).toBeInTheDocument();

    // The timeline shows each step with its time.
    const events = within(screen.getByRole("list", { name: "Events" })).getAllByRole("listitem");
    expect(events[0]).toHaveTextContent("Request created: 3 units A+ red cells, emergency.");
    expect(events[1]).toHaveTextContent("Signed off: 3 units A+.");
    expect(events.length).toBeGreaterThan(3);

    // A new request clears the desk and the private patient details.
    await user.click(screen.getByRole("button", { name: "New request" }));
    expect(desk.getSnapshot().status).toBe("empty");
    expect(patientPrivate.get()).toBeNull();
  });
});

it("fills untouched fields from agent drafts while preserving edits", async () => {
  desk.newRequest();
  const user = userEvent.setup();
  render(
    <TooltipProvider>
      <App />
    </TooltipProvider>,
  );
  await user.type(screen.getByLabelText("Patient name"), "Sample");
  const units = screen.getByLabelText("Units of red cells");
  await user.clear(units);
  await user.type(units, "4");
  const at = new Date();
  at.setDate(at.getDate() + 1);
  at.setHours(11, 17, 0, 0);
  act(() => {
    expect(
      desk.draftRequest({ group: "B+", units: 2, urgency: "routine", neededBy: at.toISOString() })
        .ok,
    ).toBe(true);
  });
  expect(screen.getByLabelText("Patient blood group")).toHaveValue("B+");
  expect(document.querySelector('input[type="time"]')).toHaveValue("11:17");
  expect(units).toHaveValue(4);
  expect(screen.getByLabelText("Patient name")).toHaveValue("Sample");
});

it("shows the reserved quantity and badge only after bank approval", () => {
  desk.newRequest();
  desk.draftRequest({
    group: "A+",
    units: 2,
    urgency: "urgent",
    neededBy: new Date(Date.now() + 3600000).toISOString(),
  });
  desk.signOff(desk.getSnapshot().version);
  render(
    <TooltipProvider>
      <App />
    </TooltipProvider>,
  );
  act(() => {
    desk.recordOffer({
      bankId: "northgate",
      bankName: "Northgate Blood Centre",
      group: "A+",
      unitsAvailable: 4,
      earliestExpiry: new Date(Date.now() + 7 * 86400000).toISOString(),
      travelMinutes: 35,
      updatedAt: new Date().toISOString(),
    });
  });
  expect(screen.getByRole("table")).toHaveTextContent(
    "Exact group, can supply all units, fresh stock.",
  );
  const { reference: requestRef, request } = desk.getSnapshot();
  const reference = "NGH-7K2Q9D";
  act(() => {
    desk.prepareHold({ purpose: "reserve" });
    expect(
      desk.recordHold("northgate", {
        ok: true,
        reference,
        requestRef,
        status: "pending",
        group: "A+",
        units: 2,
        neededBy: request!.neededBy,
      }).ok,
    ).toBe(true);
  });
  expect(screen.queryByText("Reserved")).toBeNull();
  const offersTable = () =>
    screen.getByRole("columnheader", { name: "Units at time of offer" }).closest("table");
  expect(offersTable()).not.toHaveTextContent("2 reserved");
  act(() => {
    desk.updateHold("northgate", {
      ok: true,
      reference,
      requestRef,
      status: "approved",
      decidedAt: new Date().toISOString(),
    });
  });
  expect(screen.getByText("Reserved")).toBeInTheDocument();
  expect(offersTable()).toHaveTextContent("4 offered");
  // The figure is the bank's at the time of its offer, not live stock (9).
  expect(screen.getByRole("columnheader", { name: "Units at time of offer" })).toBeInTheDocument();
  expect(offersTable()).toHaveTextContent("2 reserved");
  act(() => {
    desk.newRequest();
  });
  expect(screen.queryByText("Reserved")).toBeNull();
});
