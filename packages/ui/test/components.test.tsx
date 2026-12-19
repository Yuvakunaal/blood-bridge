// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Droplet, Hospital, Inbox, Warehouse } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  EmptyState,
  IconButton,
  PersonaSwitch,
  SAMPLE_DATA_TEXT,
  STATUSES,
  StatusBadge,
  Table,
  TableBody,
  TableCell,
  TableRow,
  ThemeSwitch,
  THEME_KEY,
  TooltipProvider,
  TopBar,
  resolveTheme,
  type Status,
} from "../src/index.js";

const PERSONAS = [
  { value: "coordinator", label: "Hospital coordinator", icon: Hospital },
  {
    value: "staff",
    label: "Blood bank staff",
    icon: Warehouse,
    href: "http://localhost:8081/?persona=staff",
  },
] as const;

describe("StatusBadge", () => {
  it.each(Object.keys(STATUSES) as Status[])(
    "%s shows a text label and a hidden icon",
    (status) => {
      const { container } = render(<StatusBadge status={status} />);
      const badge = container.querySelector(`[data-status="${status}"]`)!;
      expect(badge).toHaveTextContent(STATUSES[status].label);
      expect(badge.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    },
  );

  it("takes a custom label", () => {
    render(<StatusBadge status="answered" label="Offer received 4 min ago" />);
    expect(screen.getByText("Offer received 4 min ago")).toBeInTheDocument();
  });
});

describe("PersonaSwitch", () => {
  it("marks the current persona and links to the other site in a new tab", () => {
    render(<PersonaSwitch value="coordinator" options={PERSONAS} />);
    const group = screen.getByRole("group", { name: "Viewing as" });
    expect(group).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Hospital coordinator" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const link = screen.getByRole("link", { name: /Blood bank staff/ });
    expect(link).toHaveAttribute("href", "http://localhost:8081/?persona=staff");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveTextContent("(opens in a new tab)");
  });

  it("switches in place when an option has no link", async () => {
    const onChange = vi.fn();
    const options = [PERSONAS[0], { value: "staff", label: "Blood bank staff", icon: Warehouse }];
    render(<PersonaSwitch value="coordinator" options={options} onChange={onChange} />);
    await userEvent.click(screen.getByRole("button", { name: "Blood bank staff" }));
    expect(onChange).toHaveBeenCalledWith("staff");
    await userEvent.click(screen.getByRole("button", { name: "Hospital coordinator" }));
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});

describe("PersonaSwitch short labels", () => {
  it("shows a short label on phones but keeps the full name for screen readers", () => {
    const options = [
      {
        value: "coordinator",
        label: "Hospital coordinator",
        shortLabel: "Coordinator",
        icon: Hospital,
      },
    ];
    render(<PersonaSwitch value="coordinator" options={options} />);
    const button = screen.getByRole("button", { name: /Hospital coordinator/ });
    expect(button).toHaveTextContent("Coordinator");
    expect(screen.getByText("Coordinator")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("TopBar", () => {
  it("shows the site name, the sample-data notice and the persona switch", () => {
    render(
      <TooltipProvider>
        <TopBar
          siteName="Blood Bridge"
          siteIcon={Droplet}
          context="Sundarpur City Hospital"
          persona="coordinator"
          personas={PERSONAS}
          actions={<Button>Guided demo</Button>}
        />
      </TooltipProvider>,
    );
    expect(screen.getByRole("banner")).toHaveTextContent("Blood Bridge");
    expect(screen.getByText(SAMPLE_DATA_TEXT)).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Viewing as" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guided demo" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Theme" })).toBeInTheDocument();
  });

  it("shows no role switch when the site has one role", () => {
    render(
      <TooltipProvider>
        <TopBar siteName="Blood Bridge" siteIcon={Droplet} context="Sundarpur City Hospital" />
      </TooltipProvider>,
    );
    expect(screen.queryByRole("group", { name: "Viewing as" })).toBeNull();
    expect(screen.getByText(SAMPLE_DATA_TEXT)).toBeInTheDocument();
  });
});

describe("ThemeSwitch", () => {
  it("follows the device until a theme is chosen", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });

  it("sets the theme on the page, remembers it, and goes back to the device's", async () => {
    localStorage.clear();
    render(
      <TooltipProvider>
        <ThemeSwitch />
      </TooltipProvider>,
    );
    const device = screen.getByRole("button", { name: "Match device theme" });
    expect(device).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Dark theme" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(localStorage.getItem(THEME_KEY)).toBe("dark");
    expect(screen.getByRole("button", { name: "Dark theme" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await userEvent.click(device);
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(document.documentElement.dataset.theme).toBe("light");
  });
});

describe("Button and IconButton", () => {
  it("a button defaults to type=button, so it never submits a form by accident", () => {
    render(<Button icon={Inbox}>Reserve 2 units</Button>);
    const button = screen.getByRole("button", { name: "Reserve 2 units" });
    expect(button).toHaveAttribute("type", "button");
    expect(button.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("an icon-only button is named by its label and shows it as a tooltip on focus", async () => {
    render(
      <TooltipProvider>
        <IconButton icon={Inbox} label="Open holds inbox" />
      </TooltipProvider>,
    );
    const button = screen.getByRole("button", { name: "Open holds inbox" });
    await userEvent.tab();
    expect(button).toHaveFocus();
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Open holds inbox");
  });
});

describe("Dialog", () => {
  it("is a named dialog with its own buttons, and Escape closes it", async () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent showClose={false}>
          <DialogTitle>Sign off this request?</DialogTitle>
          <DialogDescription>After sign-off, the group and units cannot change.</DialogDescription>
          <DialogFooter>
            <Button>Keep editing</Button>
            <Button variant="primary">Sign off request</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog", { name: "Sign off this request?" });
    expect(dialog).toHaveAccessibleDescription(
      "After sign-off, the group and units cannot change.",
    );
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("Table and EmptyState", () => {
  it("numeric cells use the mono font and align right", () => {
    render(
      <Table>
        <TableBody>
          <TableRow changed>
            <TableCell mono>O−</TableCell>
            <TableCell numeric>6</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    expect(screen.getByText("6")).toHaveClass("num", "text-right");
    expect(screen.getByText("O−")).toHaveClass("num");
    expect(screen.getByText("O−")).not.toHaveClass("text-right");
    expect(screen.getByRole("row")).toHaveClass("animate-row-changed");
  });

  it("an empty state says what to do next", () => {
    render(
      <EmptyState
        icon={Inbox}
        title="No holds waiting"
        description="New holds from hospitals appear here."
      />,
    );
    expect(screen.getByText("No holds waiting")).toBeInTheDocument();
    expect(screen.getByText("New holds from hospitals appear here.")).toBeInTheDocument();
  });
});
