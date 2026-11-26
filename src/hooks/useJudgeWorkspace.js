import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { validScore, newScoreRequestId } from "@/lib/judgeScores";
import {
  readRecovery,
  writeRecovery,
  exportRecovery,
} from "@/lib/judgeStorage";

const initial = {
  judge: null,
  contestants: [],
  categories: [],
  rounds: [],
  scores: [],
  judges: [],
  categoryAssignments: [],
  roundAssignments: [],
  settings: {},
  scorecards: [],
  state: {},
};
function applyReceipt(data, receipt) {
  if (
    data.state?.generation !== receipt.generation ||
    data.judge?.id !== receipt.judge_id
  )
    return data;
  const entries = Object.entries(receipt.scores);
  const scores = data.scores.filter(
    (row) =>
      !(
        row.judge_id === receipt.judge_id &&
        row.contestant_id === receipt.contestant_id &&
        Object.hasOwn(receipt.scores, row.criterion_id)
      ),
  );
  for (const [criterion_id, score] of entries)
    scores.push({
      ...data.scores.find(
        (row) =>
          row.judge_id === receipt.judge_id &&
          row.contestant_id === receipt.contestant_id &&
          row.criterion_id === criterion_id,
      ),
      judge_id: receipt.judge_id,
      contestant_id: receipt.contestant_id,
      criterion_id,
      score,
      updated_at: receipt.saved_at,
    });
  const scorecards = (data.scorecards || []).filter(
    (card) =>
      !(
        card.judge_id === receipt.judge_id &&
        card.contestant_id === receipt.contestant_id &&
        card.round_id === receipt.round_id
      ),
  );
  scorecards.push({
    judge_id: receipt.judge_id,
    contestant_id: receipt.contestant_id,
    round_id: receipt.round_id,
    revision: receipt.revision,
    saved_at: receipt.saved_at,
  });
  return { ...data, scores, scorecards };
}
export default function useJudgeWorkspace(token) {
  const [data, setData] = useState(initial),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(null);
  const [selectedId, setSelectedId] = useState(null),
    [version, setVersion] = useState(0),
    [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null),
    [storageError, setStorageError] = useState(null),
    [assistanceBusy, setAssistanceBusy] = useState(false);
  const [persisting, setPersisting] = useState(false);
  const recovery = useRef({ drafts: {}, pending: {}, receipts: {} }),
    latest = useRef(initial),
    alive = useRef(true),
    busy = useRef(false),
    writes = useRef(Promise.resolve()),
    requestVersion = useRef(0),
    tokenScope = useRef(token);
  const persist = useCallback(() => {
    const value = structuredClone(recovery.current);
    if (alive.current && tokenScope.current === token) setPersisting(true);
    const scope = recovery.current;
    const task = writes.current
      .catch(() => {})
      .then(async () => {
        const revision = await writeRecovery(
          token,
          value,
          scope.storage_revision || 0,
        );
        scope.storage_revision = revision;
      });
    writes.current = task;
    task.then(
      () => {
        if (alive.current && tokenScope.current === token) {
          setStorageError(null);
          if (writes.current === task) setPersisting(false);
        }
      },
      (err) => {
        if (alive.current && tokenScope.current === token) {
          setStorageError(
            err.message ||
              "Device recovery storage is unavailable. Keep this page open and export your pending scores.",
          );
          if (writes.current === task) setPersisting(false);
        }
      },
    );
    return task;
  }, [token]);
  const changed = () => setVersion((value) => value + 1);
  const deliver = useCallback(
    async (key, request) => {
      if (!alive.current || tokenScope.current !== token) return false;
      try {
        const receipt = await supabase.submitScorecard(request, token);
        if (tokenScope.current !== token) return true;
        // A partial autosave only clears the fields acknowledged by the server.
        const draft = recovery.current.drafts[key];
        if (draft) {
          for (const [id, value] of Object.entries(request.scores))
            if (draft.values[id] !== "" && Number(draft.values[id]) === value)
              delete draft.values[id];
          if (!Object.keys(draft.values).length)
            delete recovery.current.drafts[key];
          else draft.base.expected_revision = receipt.revision;
        }
        delete recovery.current.pending[key];
        recovery.current.receipts[key] = {
          ...receipt,
          automatic: request.partial === true,
        };
        latest.current = applyReceipt(latest.current, receipt);
        recovery.current.workspace = latest.current;
        if (alive.current)
          setData((previous) => applyReceipt(previous, receipt));
        await persist();
        if (alive.current) {
          changed();
          setSaveError(null);
        }
        return true;
      } catch (err) {
        if (tokenScope.current !== token) return false;
        if (
          [400, 401, 403, 409].includes(err.status) &&
          recovery.current.pending[key]
        )
          recovery.current.pending[key].needsReview = err.message;
        await persist().catch(() => {});
        if (alive.current) {
          changed();
          setSaveError(
            err.message ||
              "Pending server save. Your scores remain on this device.",
          );
        }
        return false;
      }
    },
    [persist, token],
  );
  const refresh = useCallback(async () => {
    const currentVersion = ++requestVersion.current;
    try {
      const next = await supabase.workspace(token);
      if (!alive.current || currentVersion !== requestVersion.current) return;
      latest.current = next;
      setData(next);
      setError(null);
      setSelectedId((previous) =>
        next.contestants.some((c) => c.id === previous)
          ? previous
          : next.contestants[0]?.id || null,
      );
      recovery.current.workspace = next;
      await persist().catch(() => {});
      if (!alive.current || tokenScope.current !== token) return;
      if (!busy.current) {
        const queued = Object.entries(recovery.current.pending).filter(
          ([, pending]) => !pending.needsReview,
        );
        busy.current = true;
        if (queued.length) setSaving(true);
        try {
          for (const [key, pending] of queued)
            if (
              !pending.needsReview &&
              alive.current &&
              tokenScope.current === token
            ) {
              const { needsReview: _ignored, ...request } = pending;
              await deliver(key, request);
            }
        } finally {
          if (tokenScope.current === token) {
            busy.current = false;
            if (queued.length && alive.current) setSaving(false);
          }
        }
      }
    } catch (err) {
      if (alive.current && currentVersion === requestVersion.current)
        setError(err.message || "The local server could not be reached.");
    } finally {
      if (alive.current && currentVersion === requestVersion.current)
        setLoading(false);
    }
  }, [token, persist, deliver]);
  useEffect(() => {
    tokenScope.current = token;
    busy.current = false;
    setSaving(false);
    recovery.current = { drafts: {}, pending: {}, receipts: {} };
    alive.current = true;
    setLoading(true);
    setData(initial);
    setSelectedId(null);
    let channel,
      cancelled = false;
    const start = async () => {
      try {
        const cached = await readRecovery(token);
        if (cancelled) return;
        recovery.current = cached;
        if (cached.workspace) {
          latest.current = cached.workspace;
          setData(cached.workspace);
          setSelectedId(cached.workspace.contestants[0]?.id || null);
          setLoading(false);
        }
        changed();
      } catch {
        if (alive.current)
          setStorageError(
            "Device recovery storage is unavailable. Keep this page open and export pending scores.",
          );
      }
      if (cancelled) return;
      await refresh();
      if (!cancelled)
        channel = supabase
          .channel(`judge-${token}`)
          .on("postgres_changes", {}, refresh)
          .subscribe();
    };
    start();
    const onFocus = () => refresh();
    window.addEventListener("online", onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      alive.current = false;
      ++requestVersion.current;
      if (channel) supabase.removeChannel(channel);
      window.removeEventListener("online", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [token, refresh]);
  const activeRoundId = String(
    data.settings.active_round_id || data.rounds[0]?.id || "",
  );
  const round = data.rounds.find((r) => r.id === activeRoundId);
  const categories = useMemo(
    () => data.categories.filter((c) => c.round_id === activeRoundId),
    [data.categories, activeRoundId],
  );
  const contestant = data.contestants.find((c) => c.id === selectedId);
  const key = `${data.state?.generation}:${data.judge?.id}:${activeRoundId}:${selectedId}`;
  useEffect(() => {
    setSaveError(null);
  }, [key]);
  const criteria = categories.flatMap((c) => c.criteria || []);
  const serverValues = Object.fromEntries(
    data.scores
      .filter((s) => s.contestant_id === selectedId)
      .map((s) => [s.criterion_id, String(s.score)]),
  );
  const draft = recovery.current.drafts[key];
  const values = { ...serverValues, ...draft?.values };
  const dirty = Boolean(draft);
  const pending = recovery.current.pending[key];
  const needsReview = Boolean(pending?.needsReview);
  const isLocked =
    data.settings.is_locked === "true" ||
    !data.judge?.active ||
    !criteria.length;
  const complete =
    criteria.length > 0 &&
    criteria.every((c) => validScore(values[c.id], c.max_points));
  const total = categories.reduce(
    (sum, c) =>
      sum +
      (c.criteria.length
        ? (c.criteria.reduce(
            (n, criterion) =>
              n +
              (Number(values[criterion.id]) || 0) /
                Number(criterion.max_points),
            0,
          ) /
            c.criteria.length) *
          Number(c.percentage)
        : 0),
    0,
  );
  const base = () => ({
    ...data.state,
    round_id: activeRoundId,
    expected_revision:
      data.scorecards?.find(
        (c) => c.contestant_id === selectedId && c.round_id === activeRoundId,
      )?.revision || 0,
  });
  const setValue = (id, value) => {
    if (pending) {
      setSaveError(
        "Finish or review the pending server save before editing this scorecard.",
      );
      return;
    }
    const current = recovery.current.drafts[key] || {
      values: {},
      base: base(),
    };
    current.values[id] = value;
    recovery.current.drafts[key] = current;
    setSaveError(null);
    changed();
    persist().catch(() => {});
  };
  const autosave = useCallback(async () => {
    if (busy.current || !alive.current || tokenScope.current !== token) return;
    const current = latest.current;
    if (!current.judge?.active || current.settings.is_locked !== "false")
      return;
    const allowed = current.categories
      .filter(
        (category) => category.round_id === current.settings.active_round_id,
      )
      .flatMap((category) => category.criteria || []);
    const prefix = `${current.state.generation}:${current.judge.id}:${current.settings.active_round_id}:`;
    const candidates = Object.entries(recovery.current.drafts).filter(
      ([draftKey]) =>
        draftKey.startsWith(prefix) && !recovery.current.pending[draftKey],
    );
    busy.current = true;
    let sent = false;
    try {
      for (const [draftKey, draft] of candidates) {
        if (!alive.current || tokenScope.current !== token) break;
        const scores = Object.fromEntries(
          allowed
            .filter((criterion) =>
              validScore(draft.values[criterion.id], criterion.max_points),
            )
            .map((criterion) => [
              criterion.id,
              Number(draft.values[criterion.id]),
            ]),
        );
        if (!Object.keys(scores).length) continue;
        const contestant_id = draftKey.slice(prefix.length);
        if (!current.contestants.some((item) => item.id === contestant_id))
          continue;
        const request = {
          request_id: newScoreRequestId(),
          generation: draft.base.generation,
          epoch: draft.base.epoch,
          rubric_revision: draft.base.rubric_revision,
          round_id: current.settings.active_round_id,
          contestant_id,
          expected_revision: draft.base.expected_revision,
          scores,
          partial: true,
        };
        setSaving(true);
        recovery.current.pending[draftKey] = request;
        await persist();
        if (!alive.current || tokenScope.current !== token) break;
        changed();
        sent = true;
        await deliver(draftKey, request);
      }
    } catch (err) {
      if (alive.current)
        setSaveError(
          err.message ||
            "Automatic server save failed. Your device draft is retained.",
        );
    } finally {
      if (tokenScope.current === token) {
        busy.current = false;
        if (alive.current) setSaving(false);
      }
    }
    if (sent && alive.current) await refresh();
  }, [deliver, persist, refresh, token]);
  useEffect(() => {
    if (loading || isLocked || storageError || saving) return;
    const timer = setTimeout(autosave, 1000);
    return () => clearTimeout(timer);
  }, [autosave, version, loading, isLocked, storageError, saving]);
  const discard = () => {
    if (pending) {
      setSaveError(
        "A pending submission may already be on the server. Reconnect and reconcile it first.",
      );
      return;
    }
    delete recovery.current.drafts[key];
    changed();
    setSaveError(null);
    persist().catch(() => {});
  };
  const review = async () => {
    const current = latest.current;
    if (
      error ||
      current.settings.active_round_id !== activeRoundId ||
      current.settings.is_locked !== "false"
    )
      return;
    delete recovery.current.pending[key];
    if (recovery.current.drafts[key])
      recovery.current.drafts[key].base = {
        ...current.state,
        round_id: activeRoundId,
        expected_revision:
          current.scorecards?.find(
            (c) =>
              c.contestant_id === selectedId && c.round_id === activeRoundId,
          )?.revision || 0,
      };
    changed();
    await persist();
    setSaveError(null);
  };
  const save = async () => {
    if (busy.current || isLocked || !complete || !contestant || needsReview)
      return false;
    busy.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      let request = recovery.current.pending[key];
      if (!request) {
        const origin = draft?.base || base();
        request = {
          request_id: newScoreRequestId(),
          generation: origin.generation,
          epoch: origin.epoch,
          rubric_revision: origin.rubric_revision,
          round_id: activeRoundId,
          contestant_id: contestant.id,
          expected_revision: origin.expected_revision,
          scores: Object.fromEntries(
            criteria.map((c) => [c.id, Number(values[c.id])]),
          ),
        };
        recovery.current.pending[key] = request;
        // Immutable request must be durable before the network send.
        await persist();
        changed();
      }
      const saved = await deliver(key, request);
      if (!alive.current || tokenScope.current !== token) return saved;
      busy.current = false;
      if (saved) await refresh();
      return saved;
    } catch (err) {
      setSaveError(
        err.message ||
          "Could not persist your submission. Export your input before closing this page.",
      );
      return false;
    } finally {
      if (tokenScope.current === token) {
        busy.current = false;
        if (alive.current) setSaving(false);
      }
    }
  };
  const requestAssistance = async () => {
    if (assistanceBusy || !data.judge) return;
    setAssistanceBusy(true);
    try {
      await supabase.assistance(Boolean(data.assistancePending), token);
      await refresh();
    } finally {
      setAssistanceBusy(false);
    }
  };
  useEffect(() => {
    const warn = (event) => {
      if (
        Object.keys(recovery.current.drafts).length ||
        Object.keys(recovery.current.pending).length
      ) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  return {
    ...data,
    categories,
    round,
    activeRoundId,
    loading,
    error,
    refresh,
    contestant,
    selectedId,
    setSelectedId,
    values,
    setValue,
    dirty,
    discard,
    isLocked,
    complete,
    criterionStates: Object.fromEntries(
      criteria.map((criterion) => {
        const value = values[criterion.id];
        const state = !validScore(value, criterion.max_points)
          ? "empty"
          : pending && Object.hasOwn(pending.scores, criterion.id)
            ? pending.needsReview
              ? "review"
              : "pending"
            : Object.hasOwn(draft?.values || {}, criterion.id)
              ? "draft"
              : "saved";
        return [criterion.id, state];
      }),
    ),
    total,
    saving,
    save,
    saveError,
    storageError,
    persisting,
    needsReview,
    review,
    pending: Boolean(pending),
    pendingCount: Object.keys(recovery.current.pending).length,
    savedAt: recovery.current.receipts[key]
      ? new Date(recovery.current.receipts[key].saved_at)
      : undefined,
    autosaved: Boolean(recovery.current.receipts[key]?.automatic),
    assistancePending: Boolean(data.assistancePending),
    assistanceBusy,
    requestAssistance,
    exportPending: () => exportRecovery(recovery.current),
    version,
    completedContestants: data.contestants.filter(
      (c) =>
        criteria.length &&
        criteria.every((criterion) =>
          data.scores.some(
            (s) => s.contestant_id === c.id && s.criterion_id === criterion.id,
          ),
        ),
    ).length,
  };
}
