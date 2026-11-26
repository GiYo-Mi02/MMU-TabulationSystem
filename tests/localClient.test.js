import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { supabase } from "@/lib/supabase";
let health, sources, subscriptions, offline;
class LocalEvents {
  constructor() {
    sources.push(this);
  }
  close = vi.fn();
}
function subscribe(callback = vi.fn()) {
  const channel = supabase
    .channel("test")
    .on("postgres_changes", {}, callback)
    .subscribe();
  subscriptions.push(channel);
  return { channel, callback };
}
beforeEach(() => {
  vi.useFakeTimers();
  sources = [];
  subscriptions = [];
  offline = false;
  health = { ok: true, generation: "event-one", revision: "1" };
  vi.stubGlobal("EventSource", LocalEvents);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      if (offline) throw new TypeError("Server unavailable");
      return new Response(JSON.stringify(health), { status: 200 });
    }),
  );
});
afterEach(() => {
  subscriptions.forEach((channel) => channel.unsubscribe());
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("Local change notifications", () => {
  it("keeps judge authorization scoped to its link when a shared station switches judges", async () => {
    fetch.mockImplementation(
      async (path, options = {}) =>
        new Response(
          JSON.stringify(
            path === "/api/judge/session"
              ? { token: `session-${JSON.parse(options.body).token}` }
              : {},
          ),
          { status: 200 },
        ),
    );
    await supabase.workspace("judge-a");
    await supabase.workspace("judge-b");
    await supabase.submitScorecard({ scores: { criterion: 10 } }, "judge-a");
    expect(fetch.mock.calls.at(-1)[1].headers.Authorization).toBe(
      "Bearer session-judge-a",
    );
    await supabase.submitScorecard({ scores: { criterion: 20 } }, "judge-b");
    expect(fetch.mock.calls.at(-1)[1].headers.Authorization).toBe(
      "Bearer session-judge-b",
    );
  });
  it("keeps unchanged health polls silent and refreshes only after a data revision changes", async () => {
    const { callback } = subscribe();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(15000);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(callback).not.toHaveBeenCalled();
    health = { ...health, revision: "2" };
    await vi.advanceTimersByTimeAsync(5000);
    expect(callback).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(10000);
    expect(callback).toHaveBeenCalledTimes(1);
  });
  it("recovers a connection and detects a different database generation", async () => {
    const { callback } = subscribe();
    await vi.advanceTimersByTimeAsync(0);
    offline = true;
    await vi.advanceTimersByTimeAsync(5000);
    expect(callback).not.toHaveBeenCalled();
    offline = false;
    await vi.advanceTimersByTimeAsync(5000);
    expect(callback).toHaveBeenCalledTimes(1);
    health = { ...health, generation: "event-two" };
    await vi.advanceTimersByTimeAsync(5000);
    expect(callback).toHaveBeenCalledTimes(2);
  });
  it("unsubscribes idempotently and stops polling after the last subscriber leaves", async () => {
    const a = subscribe(),
      b = subscribe();
    await vi.advanceTimersByTimeAsync(0);
    a.channel.unsubscribe();
    a.channel.unsubscribe();
    expect(sources[0].close).not.toHaveBeenCalled();
    b.channel.unsubscribe();
    expect(sources[0].close).toHaveBeenCalledTimes(1);
    const calls = fetch.mock.calls.length;
    await vi.advanceTimersByTimeAsync(15000);
    expect(fetch).toHaveBeenCalledTimes(calls);
  });
});
