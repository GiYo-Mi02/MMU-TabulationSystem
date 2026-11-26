import { it, expect, vi } from "vitest";
import { newScoreRequestId } from "@/lib/judgeScores";
it("creates secure submission IDs when a LAN HTTP browser lacks randomUUID", () => {
  const getRandomValues = crypto.getRandomValues.bind(crypto);
  vi.stubGlobal("crypto", { getRandomValues });
  try {
    const first = newScoreRequestId(),
      second = newScoreRequestId();
    expect(first).toMatch(
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    );
    expect(first).not.toBe(second);
  } finally {
    vi.unstubAllGlobals();
  }
});
