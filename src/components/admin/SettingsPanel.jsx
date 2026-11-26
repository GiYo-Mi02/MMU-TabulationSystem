import { useCallback, useEffect, useRef, useState } from "react";
import { Lock, Unlock, Eye, EyeOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase, request } from "@/lib/supabase";
import PageHeading from "@/components/ui/PageHeading";
import StatusBadge from "@/components/ui/StatusBadge";
import DataState from "@/components/ui/DataState";
import Modal from "@/components/ui/Modal";
import LiveIndicator from "@/components/ui/LiveIndicator";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import useConfirmation from "@/hooks/useConfirmation";

export default function SettingsPanel() {
  const [settings, setSettings] = useState(null);
  const [roundName, setRoundName] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [resetMode, setResetMode] = useState(null);
  const [confirmation, setConfirmation] = useState("");
  const editingName = useRef(false);
  const { confirmAction, confirmationDialog } = useConfirmation();
  const refresh = useCallback(async () => {
    const { data, error: failure } = await supabase
      .from("settings")
      .select("key,value");
    if (failure) {
      setError(failure.message);
      return;
    }
    const next = Object.fromEntries(data.map((item) => [item.key, item.value]));
    setSettings(next);
    if (!editingName.current) setRoundName(next.round_name || "");
    setError(null);
  }, []);
  useEffect(() => {
    refresh();
    const channel = supabase
      .channel("settings-panel")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "settings" },
        refresh,
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [refresh]);
  const save = async (key, value) => {
    setBusy(true);
    try {
      const { error: failure } = await supabase
        .from("settings")
        .upsert({ key, value: String(value) }, { onConflict: "key" });
      if (failure) throw failure;
      if (key === "round_name") editingName.current = false;
      toast.success("Event setting updated");
      await refresh();
    } catch (err) {
      toast.error(err.message || "The setting could not be saved. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const reset = async () => {
    if (confirmation !== "RESET") return;
    setBusy(true);
    try {
      await request("/admin/reset", {
        method: "POST",
        body: { mode: resetMode, confirmation },
        signal: AbortSignal.timeout(120000),
      });
      toast.success(
        resetMode === "all"
          ? "Judges, contestants, and scores reset"
          : "Scores reset",
      );
      setResetMode(null);
      await refresh();
    } catch {
      toast.error(
        "Reset did not finish. Review the remaining data before retrying.",
      );
    } finally {
      setBusy(false);
    }
  };
  const locked = settings?.is_locked === "true";
  const visible = settings?.scores_visible !== "false";
  return (
    <div>
      <PageHeading
        title="Event settings"
        description="Control scoring access, audience visibility, and competition data."
      />
      {error && (
        <div className="inline-alert" role="alert">
          Settings could not load.
          <Button variant="outline" onClick={refresh}>
            Retry
          </Button>
        </div>
      )}
      {!settings ? (
        <DataState loading={!error} error={error} onRetry={refresh} />
      ) : (
        <div className="space-y-5">
          <section className="ui-card border bg-card p-6">
            <h2 className="section-title">Round display name</h2>
            <p className="section-description mb-5">
              The label shown in the judge workspace.
            </p>
            <form
              className="flex gap-3 flex-wrap"
              onSubmit={(event) => {
                event.preventDefault();
                save("round_name", roundName.trim());
              }}
            >
              <label className="sr-only" htmlFor="round-name">
                Round display name
              </label>
              <Input
                id="round-name"
                className="max-w-md"
                value={roundName}
                onChange={(event) => {
                  editingName.current = true;
                  setRoundName(event.target.value);
                }}
              />
              <Button type="submit" disabled={!roundName.trim() || busy}>
                Save name
              </Button>
            </form>
          </section>
          <section className="ui-card border bg-card p-6">
            <div className="flex justify-between gap-5 flex-wrap">
              <div>
                <h2 className="section-title">Scoring access</h2>
                <p className="section-description mb-4">
                  Lock scoring after checking all expected submissions.
                </p>
                <StatusBadge tone={locked ? "danger" : "success"}>
                  {locked ? "Scoring locked" : "Scoring open"}
                </StatusBadge>
              </div>
              <Button
                variant="outline"
                disabled={busy}
                onClick={async () => {
                  if (
                    await confirmAction({
                      title: locked ? "Reopen scoring?" : "Lock scoring?",
                      description: locked
                        ? "Judges can submit and edit scores again."
                        : "Judges will be unable to submit or edit scores.",
                      label: locked ? "Reopen scoring" : "Lock scoring",
                    })
                  )
                    save("is_locked", !locked);
                }}
              >
                {locked ? <Unlock size={17} /> : <Lock size={17} />}
                {locked ? "Reopen scoring" : "Lock scoring"}
              </Button>
            </div>
          </section>
          <section className="ui-card border bg-card p-6">
            <div className="flex justify-between gap-5 flex-wrap">
              <div>
                <h2 className="section-title">Audience display</h2>
                <p className="section-description mb-4">
                  Hide results during breaks or while tabulation is in progress.
                </p>
                <StatusBadge tone={visible ? "success" : "neutral"}>
                  {visible ? "Scores visible" : "Scores hidden"}
                </StatusBadge>
              </div>
              <Button
                disabled={busy}
                variant="outline"
                onClick={() => save("scores_visible", !visible)}
              >
                {visible ? <EyeOff size={17} /> : <Eye size={17} />}
                {visible ? "Hide scores" : "Show scores"}
              </Button>
            </div>
          </section>
          <section className="ui-card border border-destructive/30 bg-card p-6">
            <h2 className="section-title text-destructive">
              Reset competition data
            </h2>
            <p className="section-description mb-5">
              Permanent actions. Export your scores and roster before
              continuing.
            </p>
            <div className="flex flex-col gap-4">
              <div className="flex justify-between gap-4 items-center flex-wrap border-t border-border pt-4">
                <div>
                  <h3 className="font-semibold">Reset scores</h3>
                  <p className="section-description">
                    Delete recorded scores. Keep the judges and contestants.
                  </p>
                </div>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setResetMode("scores");
                    setConfirmation("");
                  }}
                >
                  <Trash2 size={16} />
                  Reset scores
                </Button>
              </div>
              <div className="flex justify-between gap-4 items-center flex-wrap border-t border-border pt-4">
                <div>
                  <h3 className="font-semibold">Reset roster and scores</h3>
                  <p className="section-description">
                    Delete judges, contestants, and their scores. Keep round and
                    category definitions.
                  </p>
                </div>
                <Button
                  variant="destructive"
                  disabled={busy}
                  onClick={() => {
                    setResetMode("all");
                    setConfirmation("");
                  }}
                >
                  Reset roster & scores
                </Button>
              </div>
            </div>
          </section>
          <div className="flex items-center justify-between text-sm text-muted-foreground py-3">
            <span>Local PostgreSQL · No internet required</span>
            <Button
              variant="outline"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const result = await request("/admin/backup", {
                    method: "POST",
                    signal: AbortSignal.timeout(120000),
                  });
                  toast.success(`Backup saved: ${result.path}`);
                } catch (err) {
                  toast.error(err.message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Back up event
            </Button>
            <LiveIndicator />
          </div>
        </div>
      )}
      <Modal
        isOpen={Boolean(resetMode)}
        onClose={() => !busy && setResetMode(null)}
        title={
          resetMode === "all"
            ? "Reset roster and scores?"
            : "Reset all recorded scores?"
        }
        size="sm"
        footer={
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setResetMode(null)}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={confirmation !== "RESET" || busy}
              onClick={reset}
            >
              {busy ? "Resetting…" : "Permanently reset"}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground mb-5">
          This cannot be undone. Ensure your exports are saved before
          continuing.
        </p>
        <label className="text-sm block mb-2" htmlFor="reset-confirmation">
          Type RESET to confirm
        </label>
        <Input
          id="reset-confirmation"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          autoComplete="off"
        />
      </Modal>
      {confirmationDialog}
    </div>
  );
}
