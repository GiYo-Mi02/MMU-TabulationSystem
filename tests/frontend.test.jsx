import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import userEvent from "@testing-library/user-event";

const store = vi.hoisted(() => ({
  tables: {},
  writes: [],
  failTable: null,
  failWrite: false,
  callbacks: [],
  receipts: {},
  loseResponse: false,
  holdSave: null,
}));
vi.mock("@/lib/supabase", async () => {
  const { computeCompetitionStandings } = await import("../src/lib/scoring.js");
  function query(table) {
    const filters = [];
    let single = false,
      head = false,
      action = null,
      payload = null,
      range = null;
    const chain = {
      select: (_fields, options) => {
        head = Boolean(options?.head);
        return chain;
      },
      eq: (key, value) => {
        filters.push((row) => row[key] === value);
        return chain;
      },
      in: (key, values) => {
        filters.push((row) => values.includes(row[key]));
        return chain;
      },
      neq: (key, value) => {
        filters.push((row) => row[key] !== value);
        return chain;
      },
      order: () => chain,
      limit: () => chain,
      abortSignal: () => chain,
      range: (start, end) => {
        range = [start, end];
        return chain;
      },
      maybeSingle: () => {
        single = true;
        return chain;
      },
      single: () => {
        single = true;
        return chain;
      },
      upsert: (value) => {
        action = "upsert";
        payload = value;
        return chain;
      },
      insert: (value) => {
        action = "insert";
        payload = value;
        return chain;
      },
      update: (value) => {
        action = "update";
        payload = value;
        return chain;
      },
      delete: () => {
        action = "delete";
        return chain;
      },
      then: (resolve) => {
        if (table === store.failTable || (action && store.failWrite))
          return Promise.resolve(
            resolve({
              data: null,
              count: 0,
              error: { message: "Server unavailable" },
            }),
          );
        let rows = (store.tables[table] || []).filter((row) =>
          filters.every((filter) => filter(row)),
        );
        if (action) {
          store.writes.push({ table, action, payload });
          if (table === "contestant_scores" && action === "upsert") {
            for (const record of payload) {
              const index = store.tables[table].findIndex((row) =>
                ["contestant_id", "judge_id", "criterion_id"].every(
                  (key) => row[key] === record[key],
                ),
              );
              if (index < 0)
                store.tables[table].push({
                  id: `saved-${record.criterion_id}`,
                  ...record,
                });
              else
                store.tables[table][index] = {
                  ...store.tables[table][index],
                  ...record,
                };
            }
          }
        }
        const count = rows.length;
        if (range) rows = rows.slice(range[0], range[1] + 1);
        return Promise.resolve(
          resolve({
            data: head ? null : single ? rows[0] || null : rows,
            count,
            error: null,
          }),
        );
      },
    };
    return chain;
  }
  const getData = () => ({
    contestants: store.tables.contestants,
    categories: store.tables.categories,
    rounds: store.tables.rounds,
    judges: store.tables.judges,
    scores: store.tables.contestant_scores,
    roundAssignments: store.tables.round_judges,
    categoryAssignments: store.tables.category_judges,
    settings: Object.fromEntries(
      store.tables.settings.map((r) => [r.key, r.value]),
    ),
    state: { generation: "test-generation", epoch: 1, rubric_revision: 1 },
    scorecards: [],
  });
  return {
    request: async () => ({ ok: true }),
    supabase: {
      from: query,
      workspace: async (token) => {
        const judge = store.tables.judges.find((j) => j.url_token === token);
        if (!judge) throw new Error("This judge link is not valid.");
        if (store.failTable) throw new Error("Server unavailable");
        return structuredClone({
          ...getData(),
          judge,
          assistancePending: store.tables.assistance_requests.some(
            (request) => request.status === "pending",
          ),
        });
      },
      submitScorecard: async (body) => {
        if (store.holdSave) await store.holdSave;
        if (store.receipts[body.request_id])
          return store.receipts[body.request_id];
        if (store.failWrite) throw new Error("Server unavailable");
        if (getData().settings.is_locked === "true")
          throw Object.assign(new Error("Scoring locked"), { status: 409 });
        const payload = Object.entries(body.scores).map(
          ([criterion_id, score]) => ({
            criterion_id,
            score,
            judge_id: "j1",
            contestant_id: body.contestant_id,
          }),
        );
        await query("contestant_scores").upsert(payload);
        const receipt = {
          ...body,
          judge_id: "j1",
          revision: 1,
          saved_at: new Date().toISOString(),
        };
        store.receipts[body.request_id] = receipt;
        if (store.loseResponse) {
          store.loseResponse = false;
          throw new Error("Response lost after commit");
        }
        return receipt;
      },
      assistance: async (cancel) => {
        store.tables.assistance_requests = cancel
          ? []
          : [{ judge_id: "j1", status: "pending" }];
      },
      standings: async () => {
        if (store.failTable) throw new Error("Server unavailable");
        const data = getData();
        return structuredClone({
          ...data,
          standings: computeCompetitionStandings({
            ...data,
            roundJudgeAssignments: { r1: ["j1"] },
          }),
        });
      },
      saveCategory: async (body) => {
        const old = store.tables.categories.find((c) => c.id === body.id);
        const removed = old.criteria.filter(
          (c) => !body.criteria.some((k) => k.id === c.id),
        );
        if (
          removed.some((c) =>
            store.tables.contestant_scores.some((s) => s.criterion_id === c.id),
          )
        )
          throw new Error("Scored rubric frozen");
        store.writes.push({
          table: "categories",
          action: "update",
          payload: body,
        });
        store.writes.push({
          table: "criteria",
          action: "upsert",
          payload: body.criteria,
        });
      },
      channel: () => {
        const channel = {
          on: (_type, _filter, callback) => {
            store.callbacks.push(callback);
            return channel;
          },
          subscribe: () => channel,
          unsubscribe: () => {},
        };
        return channel;
      },
      removeChannel() {},
    },
  };
});
vi.mock("@/hooks/usePageMotion", async () => {
  const { useRef } = await import("react");
  return {
    default: function useMotionStub() {
      return useRef(null);
    },
  };
});

import useJudgeWorkspace from "@/hooks/useJudgeWorkspace";
import useStandings from "@/hooks/useStandings";
import Modal from "@/components/ui/Modal";
import PublicLeaderboard from "@/pages/PublicLeaderboard";
import JudgePageNew from "@/pages/JudgePageNew";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { csvCell } from "@/lib/csv";
import App from "@/App";
import AdminCompetitionEditor from "@/pages/AdminCompetitionEditor";
import useJudgeNotes from "@/hooks/useJudgeNotes";
import { writeRecovery, readRecovery } from "@/lib/judgeStorage";

beforeEach(async () => {
  await writeRecovery("valid", { drafts: {}, pending: {}, receipts: {} });
  await writeRecovery("invalid", { drafts: {}, pending: {}, receipts: {} });
  localStorage.clear();
  store.writes = [];
  store.failTable = null;
  store.failWrite = false;
  store.callbacks = [];
  store.receipts = {};
  store.loseResponse = false;
  store.holdSave = null;
  store.tables = {
    judges: [
      { id: "j1", name: "Test Judge", active: true, url_token: "valid" },
    ],
    contestants: [
      {
        id: "c1",
        name: "Test Candidate",
        number: 1,
        sex: "Female",
        college: "Test College",
      },
      { id: "c2", name: "Second Candidate", number: 2, sex: "Female" },
    ],
    rounds: [{ id: "r1", name: "Test round", order_index: 1, judge_target: 1 }],
    categories: [
      {
        id: "cat1",
        round_id: "r1",
        name: "Presentation",
        percentage: 100,
        criteria: [
          { id: "k1", name: "Presence", max_points: 10, order_index: 1 },
          { id: "k2", name: "Poise", max_points: 30, order_index: 2 },
        ],
      },
    ],
    contestant_scores: [],
    round_judges: [{ round_id: "r1", judge_id: "j1" }],
    category_judges: [],
    settings: [
      { key: "active_round_id", value: "r1" },
      { key: "is_locked", value: "false" },
      { key: "scores_visible", value: "true" },
    ],
    assistance_requests: [],
  };
});

describe("Judge scorecard integrity", () => {
  it("automatically saves a valid criterion without waiting for the whole card or a save click", async () => {
    const { result } = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setValue("k1", "0"));
    expect(result.current.criterionStates.k1).toBe("draft");
    await waitFor(
      () => expect(store.tables.contestant_scores).toHaveLength(1),
      { timeout: 4000 },
    );
    await waitFor(() =>
      expect(result.current.criterionStates.k1).toBe("saved"),
    );
    expect(store.tables.contestant_scores[0].score).toBe(0);
    expect(result.current.complete).toBe(false);
    expect(result.current.autosaved).toBe(true);
  });
  it("restores a device draft after unmount and a fresh workspace load", async () => {
    const first = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    act(() => first.result.current.setValue("k1", "7.25"));
    await waitFor(async () =>
      expect(Object.keys((await readRecovery("valid")).drafts)).toHaveLength(1),
    );
    first.unmount();
    const second = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    expect(second.result.current.values.k1).toBe("7.25");
  });
  it("retains an immutable pending request and reconciles a lost server acknowledgment on reload", async () => {
    const first = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(first.result.current.loading).toBe(false));
    act(() => {
      first.result.current.setValue("k1", "7");
      first.result.current.setValue("k2", "20");
    });
    store.loseResponse = true;
    await act(async () =>
      expect(await first.result.current.save()).toBe(false),
    );
    const recovery = await readRecovery("valid");
    expect(Object.keys(recovery.pending)).toHaveLength(1);
    expect(store.writes).toHaveLength(1);
    first.unmount();
    const second = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(second.result.current.loading).toBe(false));
    await waitFor(() => expect(second.result.current.pending).toBe(false));
    await waitFor(() => expect(second.result.current.dirty).toBe(false));
    expect(store.writes).toHaveLength(1);
    await waitFor(async () =>
      expect(Object.keys((await readRecovery("valid")).pending)).toHaveLength(
        0,
      ),
    );
  });
  it("ends loading with an explicit error for an invalid link", async () => {
    const { result } = renderHook(() => useJudgeWorkspace("invalid"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toContain("not valid");
    expect(result.current.judge).toBeNull();
  });
  it("keeps scores from other rounds and submits an explicit zero without delete-first writes", async () => {
    store.tables.contestant_scores.push({
      id: "old",
      judge_id: "j1",
      contestant_id: "c1",
      criterion_id: "another-round",
      score: 25,
    });
    const { result } = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.setValue("k1", "0");
      result.current.setValue("k2", "30");
    });
    expect(result.current.complete).toBe(true);
    await act(async () => {
      expect(await result.current.save()).toBe(true);
    });
    expect(store.writes).toHaveLength(1);
    expect(store.writes[0].action).toBe("upsert");
    expect(
      store.writes[0].payload.find((row) => row.criterion_id === "k1").score,
    ).toBe(0);
    expect(
      store.tables.contestant_scores.find((row) => row.id === "old").score,
    ).toBe(25);
    expect(result.current.dirty).toBe(false);
  });
  it("retains input and existing committed values when a save fails", async () => {
    store.tables.contestant_scores.push({
      id: "s1",
      judge_id: "j1",
      contestant_id: "c1",
      criterion_id: "k1",
      score: 5,
    });
    const { result } = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.setValue("k1", "9");
      result.current.setValue("k2", "20");
    });
    store.failWrite = true;
    await act(async () => {
      expect(await result.current.save()).toBe(false);
    });
    expect(result.current.values.k1).toBe("9");
    expect(result.current.dirty).toBe(true);
    expect(result.current.saveError).toBeTruthy();
    expect(store.tables.contestant_scores[0].score).toBe(5);
  });
  it("rechecks a newly locked round before making any score write", async () => {
    const { result } = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => {
      result.current.setValue("k1", "5");
      result.current.setValue("k2", "20");
    });
    store.tables.settings.find((row) => row.key === "is_locked").value = "true";
    await act(async () => {
      expect(await result.current.save()).toBe(false);
    });
    expect(store.writes).toHaveLength(0);
    expect(result.current.dirty).toBe(true);
  });
  it("keeps separate in-page drafts when changing contestants", async () => {
    const { result } = renderHook(() => useJudgeWorkspace("valid"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    act(() => result.current.setValue("k1", "7"));
    act(() => result.current.setSelectedId("c2"));
    expect(result.current.values.k1).toBeUndefined();
    act(() => result.current.setSelectedId("c1"));
    expect(result.current.values.k1).toBe("7");
  });
});

describe("Shared standings and UI states", () => {
  it("loads more than 1000 score records without truncation", async () => {
    store.tables.contestant_scores = Array.from(
      { length: 1205 },
      (_, index) => ({
        id: `${index}`,
        contestant_id: "c1",
        judge_id: "j1",
        criterion_id: "k1",
        score: 4,
      }),
    );
    const { result } = renderHook(useStandings);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.scores).toHaveLength(1205);
  });
  it("does not display partial standings after a database query fails", async () => {
    store.failTable = "contestant_scores";
    render(<PublicLeaderboard />);
    await screen.findByText("Unable to load this view");
    expect(screen.queryByText("Complete standings")).toBeNull();
  });
  it("hides contestant standings in confidential mode", async () => {
    store.tables.settings.find((row) => row.key === "scores_visible").value =
      "false";
    render(<PublicLeaderboard />);
    await screen.findByText("The next moment is on its way.");
    expect(screen.queryByText("Complete standings")).toBeNull();
  });
  it("renders the formerly broken public display without undefined podium variables", async () => {
    store.tables.contestant_scores = [
      {
        id: "s1",
        contestant_id: "c1",
        judge_id: "j1",
        criterion_id: "k1",
        score: 10,
      },
      {
        id: "s2",
        contestant_id: "c1",
        judge_id: "j1",
        criterion_id: "k2",
        score: 30,
      },
    ];
    render(<PublicLeaderboard />);
    await screen.findByText("Complete standings");
    expect(screen.getAllByText("Test Candidate").length).toBeGreaterThan(0);
  });
  it("shows accessible score inputs, validation, and a disabled save for incomplete input", async () => {
    render(
      <MemoryRouter initialEntries={["/judge/valid"]}>
        <Routes>
          <Route path="/judge/:token" element={<JudgePageNew />} />
        </Routes>
      </MemoryRouter>,
    );
    const field = await screen.findByRole("spinbutton", { name: /Presence/ });
    fireEvent.change(field, { target: { value: "11" } });
    expect(field.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByRole("button", { name: "Save scores" }).disabled).toBe(
      true,
    );
  });
  it("gives dialogs a title and handles Escape through the cancel event", () => {
    function Example() {
      const [open, setOpen] = useState(true);
      return (
        <Modal isOpen={open} title="Test dialog" onClose={() => setOpen(false)}>
          <button>Action</button>
        </Modal>
      );
    }
    render(<Example />);
    const dialog = screen.getByRole("dialog", { name: "Test dialog" });
    fireEvent(
      dialog,
      new Event("cancel", { bubbles: false, cancelable: true }),
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("saves a complete scorecard through the UI and shows the server acknowledgment", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter
        initialEntries={["/judge/valid"]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route path="/judge/:token" element={<JudgePageNew />} />
        </Routes>
      </MemoryRouter>,
    );
    const presence = await screen.findByRole("spinbutton", {
      name: /Presence/,
    });
    await user.type(presence, "7");
    await user.click(
      screen.getByRole("button", { name: "Select criterion: Poise" }),
    );
    await user.type(screen.getByRole("spinbutton", { name: /Poise/ }), "25");
    await user.click(screen.getByRole("button", { name: "Save scores" }));
    await screen.findByText(/^Saved at /);
    expect(store.tables.contestant_scores).toHaveLength(2);
    expect(screen.getByRole("button", { name: "Save scores" }).disabled).toBe(
      true,
    );
  });
  it("quotes CSV names correctly and protects formula-like names", () => {
    expect(csvCell('A, "B"')).toBe('"A, ""B"""');
    expect(csvCell("=SUM(A1)")).toBe('"\'=SUM(A1)"');
  });
});

describe("Reference-based judge panel interactions", () => {
  const renderJudge = () =>
    render(
      <MemoryRouter
        initialEntries={["/judge/valid"]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <Routes>
          <Route path="/judge/:token" element={<JudgePageNew />} />
        </Routes>
      </MemoryRouter>,
    );
  it("keeps next navigation in the selected division and starts each division with its first number", async () => {
    store.tables.contestants = [
      { id: "m2", name: "Male Two", sex: "Male", number: 2 },
      { id: "f2", name: "Female Two", sex: "Female", number: 2 },
      { id: "m1", name: "Male One", sex: "Male", number: 1 },
      { id: "f1", name: "Female One", sex: "Female", number: 1 },
    ];
    const user = userEvent.setup();
    renderJudge();
    await user.click(
      await screen.findByRole("button", { name: "Male candidates" }),
    );
    expect(
      screen.getByRole("heading", { name: "Male One", level: 1 }),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Next contestant: Male Two" }),
    );
    expect(
      screen.getByRole("heading", { name: "Male Two", level: 1 }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Last contestant" }).disabled,
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: "Female candidates" }));
    expect(
      screen.getByRole("heading", { name: "Female One", level: 1 }),
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Next contestant: Female Two" }),
    );
    expect(
      screen.getByRole("heading", { name: "Female Two", level: 1 }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Last contestant" }).disabled,
    ).toBe(true);
  });
  it("marks entered criteria separately from server-saved criteria and omits ordinal labels", async () => {
    const user = userEvent.setup();
    renderJudge();
    const criterion = await screen.findByRole("button", {
      name: "Select criterion: Presence",
    });
    expect(criterion.textContent).not.toMatch(/01/);
    expect(within(criterion).getByText("Not entered")).toBeTruthy();
    await user.type(
      screen.getByRole("spinbutton", { name: "Presence score" }),
      "8",
    );
    expect(within(criterion).getByText("Entered")).toBeTruthy();
    await waitFor(
      () => expect(within(criterion).getByText("Saved")).toBeTruthy(),
      { timeout: 4000 },
    );
    expect(
      within(
        screen.getByRole("button", { name: "Select criterion: Poise" }),
      ).getByText("Not entered"),
    ).toBeTruthy();
  });

  it("advances directly to the next contestant and retains the previous draft", async () => {
    const user = userEvent.setup();
    renderJudge();
    await user.type(
      await screen.findByRole("spinbutton", { name: "Presence score" }),
      "7.25",
    );
    await user.click(
      screen.getByRole("button", { name: "Next contestant: Second Candidate" }),
    );
    expect(
      screen.getByRole("heading", { name: "Second Candidate", level: 1 }),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("spinbutton", { name: "Presence score" }).value,
    ).toBe("");
    expect(
      screen.getByRole("button", { name: "Last contestant" }).disabled,
    ).toBe(true);
    await user.click(screen.getByRole("button", { name: /^Contestants/ }));
    await user.click(
      within(
        screen.getByRole("dialog", { name: "Choose a contestant" }),
      ).getByRole("button", { name: /Test Candidate/ }),
    );
    expect(
      screen.getByRole("spinbutton", { name: "Presence score" }).value,
    ).toBe("7.25");
    expect(store.writes).toHaveLength(0);
  });
  it("disables next-contestant navigation while a scorecard save is in flight", async () => {
    const user = userEvent.setup();
    renderJudge();
    await user.type(
      await screen.findByRole("spinbutton", { name: "Presence score" }),
      "7",
    );
    await user.click(
      screen.getByRole("button", { name: "Select criterion: Poise" }),
    );
    await user.type(
      screen.getByRole("spinbutton", { name: "Poise score" }),
      "20",
    );
    let finish;
    store.holdSave = new Promise((resolve) => {
      finish = resolve;
    });
    await user.click(screen.getByRole("button", { name: "Save scores" }));
    expect(
      screen.getByRole("button", { name: "Next contestant: Second Candidate" })
        .disabled,
    ).toBe(true);
    await act(async () => finish());
    await screen.findByText(/^Saved at /);
    expect(
      screen.getByRole("button", { name: "Next contestant: Second Candidate" })
        .disabled,
    ).toBe(false);
  });
  it("opens assistance directly from the header and reflects the confirmed request", async () => {
    const user = userEvent.setup();
    renderJudge();
    await user.click(
      await screen.findByRole("button", { name: "Get assistance" }),
    );
    expect(screen.queryByRole("menu")).toBeNull();
    const help = screen.getByRole("dialog", { name: "Judge assistance" });
    await user.click(
      within(help).getByRole("button", { name: "Request assistance" }),
    );
    await screen.findByRole("button", { name: "Assistance requested" });
    expect(store.tables.assistance_requests).toHaveLength(1);
  });
  it("shows the original candidate photo as accessible content in the identity panel", async () => {
    store.tables.contestants[0].photo_url = "/uploads/full-portrait.png";
    renderJudge();
    const photo = await screen.findByRole("img", { name: "Test Candidate" });
    expect(photo.getAttribute("src")).toBe("/uploads/full-portrait.png");
    expect(
      within(
        screen.getByRole("complementary", { name: "Current contestant" }),
      ).getByRole("img"),
    ).toBe(photo);
    expect(photo.closest('[aria-hidden="true"]')).toBeNull();
  });

  it("keeps assistance, settings, criterion buttons, and next-contestant navigation directly available", async () => {
    renderJudge();
    await screen.findByRole("spinbutton", { name: "Presence score" });
    for (const name of [
      "Settings",
      "Get assistance",
      "Select criterion: Presence",
      "Select criterion: Poise",
      "Next contestant: Second Candidate",
      "Save scores",
    ]) {
      expect(screen.getByRole("button", { name })).toBeTruthy();
    }
    expect(screen.queryByRole("combobox", { name: /Criterion/ })).toBeNull();
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.queryByText(/at a glance/i)).toBeNull();
    expect(document.body.textContent).not.toContain("\ufffd");
  });

  it("closes the secondary menu with Escape and restores its trigger focus", async () => {
    const user = userEvent.setup();
    renderJudge();
    await screen.findByRole("spinbutton", { name: "Presence score" });
    const trigger = screen.getByRole("button", { name: "Settings" });
    await user.click(trigger);
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(
      screen.getByRole("menuitem", { name: "Review scorecard" }),
    ).toBeTruthy();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("supports long criterion button labels without a dropdown", async () => {
    store.tables.categories[0].criteria[0].name =
      "Substance of Answer & Connectivity";
    store.tables.categories[0].criteria[1].name =
      "Aesthetic Appeal (Beauty) and Manner of Delivery";
    const user = userEvent.setup();
    renderJudge();
    await user.click(
      await screen.findByRole("button", {
        name: "Select criterion: Aesthetic Appeal (Beauty) and Manner of Delivery",
      }),
    );
    expect(
      screen.getByRole("spinbutton", {
        name: "Aesthetic Appeal (Beauty) and Manner of Delivery score",
      }),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", {
          name: "Select criterion: Aesthetic Appeal (Beauty) and Manner of Delivery",
        })
        .getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.queryByRole("combobox", { name: /Criterion/ })).toBeNull();
  });

  it("changes criterion buttons without losing an earlier score", async () => {
    const user = userEvent.setup();
    renderJudge();
    await user.type(
      await screen.findByRole("spinbutton", { name: "Presence score" }),
      "6.5",
    );
    await user.click(
      screen.getByRole("button", { name: "Select criterion: Poise" }),
    );
    expect(screen.getByRole("spinbutton", { name: "Poise score" }).value).toBe(
      "",
    );
    await user.click(
      screen.getByRole("button", { name: "Select criterion: Presence" }),
    );
    expect(
      screen.getByRole("spinbutton", { name: "Presence score" }).value,
    ).toBe("6.5");
    expect(screen.queryByRole("tablist")).toBeNull();
  });

  it("chooses contestants from the portrait drawer while keeping per-contestant drafts", async () => {
    const user = userEvent.setup();
    renderJudge();
    await user.type(
      await screen.findByRole("spinbutton", { name: "Presence score" }),
      "7",
    );
    await user.click(screen.getByRole("button", { name: /^Contestants/ }));
    let drawer = screen.getByRole("dialog", { name: "Choose a contestant" });
    await user.click(
      within(drawer).getByRole("button", { name: /Second Candidate/ }),
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "Second Candidate",
    );
    expect(
      screen.getByRole("spinbutton", { name: "Presence score" }).value,
    ).toBe("");
    await user.click(screen.getByRole("button", { name: /^Contestants/ }));
    drawer = screen.getByRole("dialog", { name: "Choose a contestant" });
    await user.click(
      within(drawer).getByRole("button", { name: /Test Candidate/ }),
    );
    expect(
      screen.getByRole("spinbutton", { name: "Presence score" }).value,
    ).toBe("7");
  });

  it("opens the criteria side panel with actual category and point limits", async () => {
    const user = userEvent.setup();
    renderJudge();
    await screen.findByRole("spinbutton", { name: "Presence score" });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(
      screen.getByRole("menuitem", { name: "Scoring criteria guide" }),
    );
    const guide = screen.getByRole("dialog", { name: "Scoring criteria" });
    expect(guide.classList.contains("judge-sheet")).toBe(true);
    expect(
      within(guide).getByRole("heading", { name: "Presentation" }),
    ).toBeTruthy();
    expect(within(guide).getByRole("cell", { name: "30" })).toBeTruthy();
  });

  it("removes contestant details and score inputs in hidden mode, then restores the draft", async () => {
    const user = userEvent.setup();
    renderJudge();
    await user.type(
      await screen.findByRole("spinbutton", { name: "Presence score" }),
      "8",
    );
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(
      screen.getByRole("menuitem", { name: "Hide scoring screen" }),
    );
    expect(screen.queryByRole("spinbutton")).toBeNull();
    expect(
      screen.queryByRole("heading", { name: "Test Candidate" }),
    ).toBeNull();
    await user.click(
      within(screen.getByRole("main")).getByRole("button", {
        name: "Show scoring screen",
      }),
    );
    expect(
      screen.getByRole("spinbutton", { name: "Presence score" }).value,
    ).toBe("8");
  });

  it("keeps local notes separate for each contestant and restores them on remount", async () => {
    const { result, rerender, unmount } = renderHook(
      ({ contestantId }) => useJudgeNotes("j1", "r1", contestantId),
      { initialProps: { contestantId: "c1" } },
    );
    act(() => result.current.setNote("Confident opening"));
    rerender({ contestantId: "c2" });
    expect(result.current.note).toBe("");
    act(() => result.current.setNote("Strong delivery"));
    rerender({ contestantId: "c1" });
    expect(result.current.note).toBe("Confident opening");
    unmount();
    const restored = renderHook(() => useJudgeNotes("j1", "r1", "c1"));
    expect(restored.result.current.note).toBe("Confident opening");
    expect(store.writes).toHaveLength(0);
  });

  it("keeps a note visible and reports failure when local persistence is unavailable", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Storage unavailable");
    });
    const { result } = renderHook(() => useJudgeNotes("j1", "r1", "c1"));
    act(() => result.current.setNote("Keep this visible"));
    expect(result.current.note).toBe("Keep this visible");
    expect(result.current.saved).toBe(false);
  });

  it("respects the device reduced-motion preference in panel settings", async () => {
    const user = userEvent.setup();
    renderJudge();
    await screen.findByRole("spinbutton", { name: "Presence score" });
    await user.click(screen.getByRole("button", { name: "Settings" }));
    await user.click(screen.getByRole("menuitem", { name: "Panel settings" }));
    const toggle = screen.getByRole("switch", {
      name: "Reduce visual effects",
    });
    expect(toggle.checked).toBe(true);
    expect(toggle.disabled).toBe(true);
    expect(
      screen.getByText("Reduced motion is enabled by your device preferences."),
    ).toBeTruthy();
  });
});

describe("Competition rubric edits", () => {
  it("retains criterion IDs and avoids delete/recreate writes on ordinary category edits", async () => {
    const user = userEvent.setup();
    render(<AdminCompetitionEditor />);
    await user.click(await screen.findByRole("button", { name: /^Edit$/ }));
    const name = screen.getByRole("textbox", { name: "Category name" });
    await user.clear(name);
    await user.type(name, "Updated presentation");
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const criteriaWrites = store.writes.filter(
      (write) => write.table === "criteria",
    );
    expect(criteriaWrites).toHaveLength(1);
    expect(criteriaWrites[0].action).toBe("upsert");
    expect(criteriaWrites[0].payload.map((row) => row.id)).toEqual([
      "k1",
      "k2",
    ]);
  });

  it("blocks removal of a scored criterion before any category metadata is written", async () => {
    store.tables.contestant_scores.push({
      id: "saved",
      contestant_id: "c1",
      judge_id: "j1",
      criterion_id: "k1",
      score: 8,
    });
    const user = userEvent.setup();
    render(<AdminCompetitionEditor />);
    await user.click(await screen.findByRole("button", { name: /^Edit$/ }));
    await user.click(screen.getByRole("button", { name: "Remove Presence" }));
    await user.click(screen.getByRole("button", { name: "Save Changes" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Save Changes" }).disabled,
      ).toBe(false),
    );
    expect(store.writes).toHaveLength(0);
    expect(screen.getByRole("dialog", { name: "Edit Category" })).toBeTruthy();
    expect(store.tables.contestant_scores[0].score).toBe(8);
  });
});

describe("Routed screen smoke checks with an isolated database stub", () => {
  it.each([
    ["/admin", "The stage is yours."],
    ["/admin/contestants", "Contestants"],
    ["/admin/judges", "The judging panel"],
    ["/admin/competition", "Competition editor"],
    ["/admin/leaderboard", "Live scoreboard"],
    ["/admin/results", "Results & exports"],
    ["/admin/settings", "Event settings"],
    ["/admin/assistance", "Judge assistance"],
    ["/leaderboard", /Excellence takes/],
    ["/ranking", /Excellence takes/],
  ])("renders %s without a route exception", async (path, title) => {
    window.history.replaceState({}, "", path);
    render(<App />);
    await screen.findByRole("heading", { name: title, level: 1 });
    expect(screen.queryByText("This view could not open")).toBeNull();
  });
});
