import { BookOpen, Check, Loader2, Lock, Save } from "lucide-react";
import Modal from "@/components/ui/Modal";
import DataState from "@/components/ui/DataState";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

const titles = {
  guide: "Scoring criteria",
  scorecard: "Review your scorecard",
  notes: "Private notes",
  settings: "Panel settings",
  help: "Judge assistance",
  comparison: "My submitted scores",
};

export default function JudgePanels({
  mode,
  onClose,
  workspace,
  notes,
  reducedEffects,
  systemReducedMotion,
  onReduceEffects,
  onSave,
  onAssistance,
  comparison,
  onRetryComparison,
}) {
  const side = ["guide", "notes", "scorecard", "comparison"].includes(mode);
  return (
    <Modal
      isOpen={Boolean(mode)}
      onClose={onClose}
      title={titles[mode] || "Judge panel"}
      size={side ? "lg" : "md"}
      className={`judge-dialog ${side ? "judge-sheet" : "judge-centered-dialog"} ${reducedEffects ? "reduced-effects" : ""}`}
    >
      {mode === "guide" && (
        <div className="judge-guide-content">
          {!workspace.categories.length ? (
            <DataState
              title="No criteria available"
              description="The admin has not configured categories for your active round."
            />
          ) : (
            workspace.categories.map((category) => (
              <section key={category.id}>
                <span className="judge-panel-kicker">
                  {category.percentage}% of the round score
                </span>
                <h3>{category.name}</h3>
                {category.description && <p>{category.description}</p>}
                <table>
                  <caption>Criteria for judging</caption>
                  <thead>
                    <tr>
                      <th scope="col">Criterion</th>
                      <th scope="col">Maximum points</th>
                    </tr>
                  </thead>
                  <tbody>
                    {category.criteria.map((criterion) => (
                      <tr key={criterion.id}>
                        <td>{criterion.name}</td>
                        <td>{criterion.max_points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            ))
          )}
          <p className="judge-panel-note">
            Enter an explicit score for every criterion. Zero is valid. Scores
            count toward results only after a successful save.
          </p>
        </div>
      )}
      {mode === "scorecard" && (
        <div className="judge-review-content">
          <p className="judge-panel-note">
            {workspace.contestant?.name} ·{" "}
            {workspace.round?.name || "Current round"}
          </p>
          {workspace.categories.map((category) => (
            <section key={category.id}>
              <h3>
                {category.name}
                <span>{category.percentage}%</span>
              </h3>
              {category.criteria.map((criterion) => {
                const value = workspace.values[criterion.id] ?? "";
                const invalid =
                  value !== "" &&
                  (!Number.isFinite(Number(value)) ||
                    Number(value) < 0 ||
                    Number(value) > Number(criterion.max_points));
                return (
                  <div className="judge-review-row" key={criterion.id}>
                    <label htmlFor={`review-${criterion.id}`}>
                      {criterion.name}
                      <small>0–{criterion.max_points} points</small>
                    </label>
                    <Input
                      id={`review-${criterion.id}`}
                      type="number"
                      inputMode="decimal"
                      min="0"
                      max={criterion.max_points}
                      step="0.01"
                      value={value}
                      aria-invalid={invalid || undefined}
                      disabled={workspace.isLocked || workspace.saving}
                      onChange={(event) =>
                        workspace.setValue(criterion.id, event.target.value)
                      }
                    />
                  </div>
                );
              })}
            </section>
          ))}
          {workspace.saveError && (
            <p className="judge-field-error" role="alert">
              {workspace.saveError}
            </p>
          )}
          <Button
            onClick={onSave}
            disabled={
              workspace.isLocked ||
              !workspace.complete ||
              !workspace.dirty ||
              workspace.saving
            }
          >
            {workspace.saving ? (
              <Loader2 size={16} className="animate-spin" />
            ) : (
              <Save size={16} />
            )}
            Save scores
          </Button>
        </div>
      )}
      {mode === "notes" && (
        <div className="judge-notes-content">
          <p className="judge-panel-note">
            {workspace.contestant?.name} ·{" "}
            {workspace.round?.name || "Current round"}
          </p>
          <label htmlFor="judge-private-note" className="sr-only">
            Private note for this contestant
          </label>
          <textarea
            id="judge-private-note"
            className="judge-notes-field"
            placeholder="Your observations, for your eyes only…"
            value={notes.note}
            onChange={(event) => notes.setNote(event.target.value)}
            maxLength={10000}
          />
          <p className="judge-note-storage" role="status">
            {notes.saved ? (
              <>
                <Check size={13} />
                Saved on this device. Not sent to admin.
              </>
            ) : (
              "Local storage is unavailable. Keep this page open to retain your note."
            )}
          </p>
        </div>
      )}
      {mode === "settings" && (
        <div className="judge-settings-content">
          <p className="judge-panel-note">
            A comfortable panel, on your terms.
          </p>
          <label className="judge-setting-row">
            <span>
              <strong>Reduce visual effects</strong>
              <small>
                Keep portrait transitions and ambient movement still.
              </small>
            </span>
            <input
              type="checkbox"
              role="switch"
              aria-label="Reduce visual effects"
              checked={reducedEffects}
              disabled={systemReducedMotion}
              onChange={(event) => onReduceEffects(event.target.checked)}
            />
          </label>
          {systemReducedMotion && (
            <p className="judge-panel-note">
              Reduced motion is enabled by your device preferences.
            </p>
          )}
          <div className="judge-settings-signature">
            MMU<span>University of Makati · Judge workspace</span>
          </div>
        </div>
      )}
      {mode === "help" && (
        <div className="judge-help-content">
          <span className="judge-help-symbol" aria-hidden="true">
            {workspace.assistancePending ? (
              <Check size={26} />
            ) : (
              <BookOpen size={26} />
            )}
          </span>
          <h3>
            {workspace.assistancePending
              ? "Your request is in the queue."
              : "A little help, when you need it."}
          </h3>
          <p>
            {workspace.assistancePending
              ? "The request was sent to the event admin. You can keep scoring while waiting for staff."
              : "Send an assistance request to the event admin. If the server is unreachable, contact the staff at your station."}
          </p>
          <div className="flex justify-center flex-wrap gap-3">
            <Button
              onClick={onAssistance}
              disabled={workspace.assistanceBusy}
              variant={workspace.assistancePending ? "outline" : "default"}
            >
              {workspace.assistanceBusy
                ? "Sending…"
                : workspace.assistancePending
                  ? "Cancel assistance request"
                  : "Request assistance"}
            </Button>
            {workspace.assistancePending && (
              <Button variant="outline" onClick={onClose}>
                Keep scoring
              </Button>
            )}
          </div>
        </div>
      )}
      {mode === "comparison" &&
        (comparison.loading || comparison.error ? (
          <DataState
            loading={comparison.loading}
            error={comparison.error}
            onRetry={onRetryComparison}
          />
        ) : !comparison.scores.length ? (
          <DataState
            title="No submitted scores yet"
            description="Saved scores for this contestant will appear here."
          />
        ) : (
          <div className="judge-guide-content">
            {workspace.judges
              .filter((judge) =>
                comparison.scores.some((score) => score.judge_id === judge.id),
              )
              .map((judge) => (
                <section key={judge.id}>
                  <h3>{judge.name}</h3>
                  {workspace.categories.map((category) => (
                    <div key={category.id}>
                      <h4>{category.name}</h4>
                      <table>
                        <thead>
                          <tr>
                            <th>Criterion</th>
                            <th>Recorded score</th>
                          </tr>
                        </thead>
                        <tbody>
                          {category.criteria.map((criterion) => (
                            <tr key={criterion.id}>
                              <td>{criterion.name}</td>
                              <td>
                                {comparison.scores.find(
                                  (score) =>
                                    score.judge_id === judge.id &&
                                    score.criterion_id === criterion.id,
                                )?.score ?? "—"}{" "}
                                / {criterion.max_points}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </section>
              ))}
          </div>
        ))}
      {workspace.isLocked && mode === "scorecard" && (
        <p className="judge-panel-note flex gap-2 mt-4">
          <Lock size={15} />
          Scoring is locked. Saved scores remain available for review.
        </p>
      )}
    </Modal>
  );
}
