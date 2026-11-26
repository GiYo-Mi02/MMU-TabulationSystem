import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { useRef } from "react";
import App from "@/App";
import { computeCompetitionStandings } from "@/lib/scoring";

vi.mock("@/hooks/usePageMotion", () => ({
  default: function useMotionStub() {
    return useRef(null);
  },
}));

const live = {
  sources: [],
  revision: 1,
  tables: {},
  pendingRead: null,
  pendingSave: null,
  writes: [],
  failSave: false,
};
class LocalEvents {
  constructor() {
    live.sources.push(this);
  }
  close = vi.fn();
  emit() {
    this.onmessage?.({
      data: JSON.stringify({ table: "*", eventType: "REFRESH" }),
    });
  }
}
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
const json = (body) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
beforeEach(() => {
  localStorage.clear();
  live.sources = [];
  live.revision = 1;
  live.pendingRead = null;
  live.pendingSave = null;
  live.writes = [];
  live.failSave = false;
  live.tables = {
    contestants: [
      {
        id: "c1",
        name: "Candidate One",
        number: 1,
        sex: "Female",
        college: "College",
        age: 20,
        photo_url: "/uploads/example.png",
      },
    ],
    judges: [
      { id: "j1", name: "Judge One", active: true, url_token: "test-token" },
    ],
    rounds: [
      { id: "r1", name: "First round", order_index: 1, judge_target: 1 },
      { id: "r2", name: "Second round", order_index: 2 },
    ],
    categories: [
      {
        id: "cat1",
        name: "Presentation",
        round_id: "r1",
        percentage: 100,
        criteria: [
          {
            id: "k1",
            category_id: "cat1",
            name: "Presence",
            max_points: 100,
            order_index: 1,
          },
        ],
      },
    ],
    round_judges: [{ round_id: "r1", judge_id: "j1" }],
    category_judges: [],
    contestant_scores: [],
    assistance_requests: [],
    settings: [
      { key: "is_locked", value: "true" },
      { key: "scores_visible", value: "false" },
      { key: "active_round_id", value: "r1" },
    ],
  };
  vi.stubGlobal("EventSource", LocalEvents);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url, options = {}) => {
      const path = String(url);
      if (path === "/api/health")
        return json({
          ok: true,
          generation: "event",
          revision: String(live.revision),
        });
      if (path === "/api/admin/session") return json({ role: "admin" });
      if (path.startsWith("/api/standings")) {
        const data = {
          contestants: live.tables.contestants,
          categories: live.tables.categories,
          rounds: live.tables.rounds,
          judges: live.tables.judges,
          scores: live.tables.contestant_scores,
          roundAssignments: live.tables.round_judges,
          categoryAssignments: live.tables.category_judges,
          settings: Object.fromEntries(
            live.tables.settings.map((r) => [r.key, r.value]),
          ),
        };
        return json({
          ...data,
          standings: computeCompetitionStandings({
            ...data,
            roundJudgeAssignments: { r1: ["j1"] },
          }),
        });
      }
      if (path === "/api/query") {
        const query = JSON.parse(options.body);
        if (query.action) {
          live.writes.push(query);
          if (live.pendingSave) await live.pendingSave.promise;
          for (const row of live.tables[query.table])
            if (query.filters.every(([key, , value]) => row[key] === value))
              Object.assign(row, query.payload);
          live.revision++;
          return json({ data: [], error: null });
        }
        if (query.table === "contestants" && live.pendingRead)
          await live.pendingRead.promise;
        let rows = live.tables[query.table] || [];
        for (const [key, operator, value] of query.filters || [])
          rows = rows.filter((row) =>
            operator === "eq"
              ? row[key] === value
              : operator === "in"
                ? value.includes(row[key])
                : row[key] !== value,
          );
        return json({
          data: query.head ? null : query.single ? rows[0] || null : rows,
          count: rows.length,
          error: null,
        });
      }
      if (path === "/api/admin/assignments") {
        live.writes.push(JSON.parse(options.body));
        if (live.pendingSave) await live.pendingSave.promise;
        if (live.failSave)
          return new Response(
            JSON.stringify({ error: { message: "Assignment save failed" } }),
            { status: 409 },
          );
        return json({ ok: true });
      }
      throw new Error(`Unexpected test request ${path}`);
    }),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
});
const open = (path) => {
  window.history.replaceState({}, "", path);
  return render(<App />);
};
async function roster() {
  open("/admin/contestants");
  await screen.findByText("Candidate One");
  return screen.getByRole("button", {
    name: /Edit Candidate One|Edit contestant/i,
  });
}

describe("Admin background updates with the real local client", () => {
  it("navigates away from roster subscriptions without crashing the results route", async () => {
    open("/admin/contestants");
    await screen.findByText("Candidate One");
    fireEvent.click(screen.getByRole("link", { name: "Results & exports" }));
    await screen.findByRole("heading", { name: "Results & exports", level: 1 });
    fireEvent.click(screen.getByRole("link", { name: "Judges" }));
    await screen.findByText("Judge One");
    fireEvent.click(screen.getByRole("link", { name: "Settings" }));
    await screen.findByRole("heading", { name: "Event settings", level: 1 });
    expect(screen.queryByText("This view could not open")).toBeNull();
  });
  it("keeps the existing roster and entered form values while a background read is pending", async () => {
    const edit = await roster();
    fireEvent.click(edit);
    const dialog = screen.getByRole("dialog", { name: "Edit Contestant" });
    const name = within(dialog).getByLabelText(/^Name/);
    fireEvent.change(name, { target: { value: "My unsaved name" } });
    live.pendingRead = deferred();
    await act(async () => live.sources.at(-1).emit());
    expect(edit.isConnected).toBe(true);
    expect(screen.queryByText("Loading your workspace")).toBeNull();
    expect(name.value).toBe("My unsaved name");
    await act(async () => live.pendingRead.resolve());
    expect(within(dialog).getByLabelText(/^Name/).value).toBe(
      "My unsaved name",
    );
  });
  it("finishes one save with the entered values while live updates arrive", async () => {
    fireEvent.click(await roster());
    const dialog = screen.getByRole("dialog", { name: "Edit Contestant" });
    fireEvent.change(within(dialog).getByLabelText(/^Name/), {
      target: { value: "Saved entered name" },
    });
    live.pendingSave = deferred();
    fireEvent.click(within(dialog).getByRole("button", { name: "Update" }));
    await waitFor(() => expect(live.writes).toHaveLength(1));
    await act(async () => {
      live.sources.at(-1).emit();
      live.sources.at(-1).emit();
    });
    expect(screen.getByRole("dialog", { name: "Edit Contestant" })).toBe(
      dialog,
    );
    expect(within(dialog).getByLabelText(/^Name/).value).toBe(
      "Saved entered name",
    );
    expect(
      within(dialog).getByRole("button", { name: "Saving..." }).disabled,
    ).toBe(true);
    expect(live.writes).toHaveLength(1);
    await act(async () => live.pendingSave.resolve());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await screen.findByText("Saved entered name");
    expect(live.writes[0].payload.name).toBe("Saved entered name");
    expect(screen.queryByText("This view could not open")).toBeNull();
  });
  it("retains round checkbox edits through an assignment refresh", async () => {
    open("/admin/judges");
    await screen.findByText("Judge One");
    fireEvent.click(screen.getByRole("button", { name: "Assign Rounds" }));
    const dialog = screen.getByRole("dialog", {
      name: "Assign Rounds to Judge One",
    });
    const checkbox = within(dialog).getByRole("checkbox", {
      name: /Second round/,
    });
    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    await act(async () => live.sources.at(-1).emit());
    expect(checkbox.checked).toBe(true);
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save Assignments" }),
    );
    await waitFor(() => expect(live.writes).toHaveLength(1));
    expect(live.writes[0].ids).toEqual(["r1", "r2"]);
  });
  it("keeps assignment input open when its save fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    open("/admin/judges");
    await screen.findByText("Judge One");
    fireEvent.click(screen.getByRole("button", { name: "Assign Rounds" }));
    const dialog = screen.getByRole("dialog", {
      name: "Assign Rounds to Judge One",
    });
    const checkbox = within(dialog).getByRole("checkbox", {
      name: /Second round/,
    });
    fireEvent.click(checkbox);
    live.failSave = true;
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Save Assignments" }),
    );
    await waitFor(() => expect(live.writes).toHaveLength(1));
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Save Assignments" })
          .disabled,
      ).toBe(false),
    );
    expect(dialog.isConnected).toBe(true);
    expect(checkbox.checked).toBe(true);
  });
  it("does not refill a cleared round-name draft after a background update", async () => {
    live.tables.settings.push({ key: "round_name", value: "Original label" });
    open("/admin/settings");
    await screen.findByDisplayValue("Original label");
    const name = screen.getByRole("textbox", { name: "Round display name" });
    fireEvent.change(name, { target: { value: "" } });
    await act(async () => live.sources.at(-1).emit());
    expect(name.value).toBe("");
  });
});
