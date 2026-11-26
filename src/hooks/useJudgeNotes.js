import { useEffect, useState } from "react";

export default function useJudgeNotes(judgeId, roundId, contestantId) {
  const key =
    judgeId && contestantId
      ? `mmu-judge-note:${judgeId}:${roundId}:${contestantId}`
      : null;
  const [current, setCurrent] = useState({ key: null, value: "", saved: true });
  useEffect(() => {
    if (!key) return;
    try {
      setCurrent({ key, value: localStorage.getItem(key) || "", saved: true });
    } catch {
      setCurrent({ key, value: "", saved: false });
    }
  }, [key]);
  const setNote = (value) => {
    if (!key) return;
    let saved = false;
    try {
      localStorage.setItem(key, value);
      saved = true;
    } catch {
      /* Keep the visible note even when browser storage is unavailable. */
    }
    setCurrent({ key, value, saved });
  };
  return {
    note: current.key === key ? current.value : "",
    saved: current.key === key && current.saved,
    setNote,
  };
}
