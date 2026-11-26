import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import {
  BookOpen,
  HelpCircle,
  EyeOff,
  Eye,
  Save,
  RotateCcw,
  Loader2,
  ArrowRight,
  StickyNote,
  Settings,
  ListChecks,
  BarChart3,
  Maximize2,
  Minimize2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import Brand from "@/components/ui/Brand";
import LiveIndicator from "@/components/ui/LiveIndicator";
import DataState from "@/components/ui/DataState";
import Portrait from "@/components/ui/Portrait";
import { Button } from "@/components/ui/Button";
import JudgeScoreControl, {
  JudgeCriterionSelector,
} from "@/components/judge/JudgeScoreControl";
import JudgeContestantDrawer from "@/components/judge/JudgeContestantDrawer";
import JudgePanels from "@/components/judge/JudgePanels";
import useJudgeWorkspace from "@/hooks/useJudgeWorkspace";
import useJudgeStageMotion from "@/hooks/useJudgeStageMotion";
import useJudgeNotes from "@/hooks/useJudgeNotes";
import useConfirmation from "@/hooks/useConfirmation";
import { sameDivisionContestants } from "@/lib/judgeScores";
import "@/styles/judge-stage.css";

export default function JudgePageNew() {
  const { token } = useParams();
  const workspace = useJudgeWorkspace(token);
  const [panel, setPanel] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [categoryId, setCategoryId] = useState(null);
  const [criterionId, setCriterionId] = useState(null);
  const [division, setDivision] = useState("All");
  const [search, setSearch] = useState("");
  const [fullscreen, setFullscreen] = useState(false);
  const menu = useRef(null);
  const menuButton = useRef(null);
  const [comparison, setComparison] = useState({
    loading: false,
    error: null,
    scores: [],
  });
  const [systemReducedMotion, setSystemReducedMotion] = useState(
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [reduceEffects, setReduceEffects] = useState(() => {
    try {
      return localStorage.getItem("mmu-judge-reduced-effects") === "true";
    } catch {
      return false;
    }
  });
  const reducedEffects = systemReducedMotion || reduceEffects;
  const scope = useJudgeStageMotion(workspace.selectedId, reducedEffects);
  const notes = useJudgeNotes(
    workspace.judge?.id,
    workspace.activeRoundId,
    workspace.selectedId,
  );
  const { confirmAction, confirmationDialog } = useConfirmation({
    className: `judge-dialog judge-centered-dialog ${reducedEffects ? "reduced-effects" : ""}`,
  });
  const { contestant, categories } = workspace;
  const divisionContestants = sameDivisionContestants(
    workspace.contestants,
    contestant,
  );
  const contestantPosition = divisionContestants.findIndex(
    (item) => item.id === workspace.selectedId,
  );
  const nextContestant =
    contestantPosition >= 0
      ? divisionContestants[contestantPosition + 1]
      : null;
  const category =
    categories.find((item) => item.id === categoryId) || categories[0];
  const criteria = category?.criteria || [];
  const criterion =
    criteria.find((item) => item.id === criterionId) || criteria[0];
  const allCriteria = categories.flatMap((item) => item.criteria);
  const enteredCount = allCriteria.filter(
    (item) =>
      workspace.values[item.id] !== undefined &&
      workspace.values[item.id] !== "",
  ).length;
  const isSaved = (item) =>
    categories.length > 0 &&
    categories.every(
      (group) =>
        group.criteria.length > 0 &&
        group.criteria.every((itemCriterion) =>
          workspace.scores.some(
            (score) =>
              score.contestant_id === item.id &&
              score.criterion_id === itemCriterion.id,
          ),
        ),
    );

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = (event) => setSystemReducedMotion(event.matches);
    media.addEventListener("change", update);
    const onFullscreen = () =>
      setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      media.removeEventListener("change", update);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, []);
  useEffect(() => {
    if (!toolsOpen) return;
    menu.current?.querySelector('[role="menuitem"]:not(:disabled)')?.focus();
    const outside = (event) => {
      if (!menu.current?.contains(event.target)) setToolsOpen(false);
    };
    const escape = (event) => {
      if (event.key === "Escape") {
        setToolsOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [toolsOpen]);
  const setMotionPreference = (value) => {
    setReduceEffects(value);
    try {
      localStorage.setItem("mmu-judge-reduced-effects", String(value));
    } catch {
      /* Preference remains active on this page. */
    }
  };
  const save = async () => {
    if (await workspace.save()) toast.success("Scores saved successfully");
  };
  const openPanel = (mode) => {
    setPanel(mode);
    setToolsOpen(false);
  };
  const closePanel = () => {
    setPanel(null);
    menuButton.current?.focus();
  };
  const showComparison = async () => {
    if (!contestant) return;
    openPanel("comparison");
    setComparison({ loading: true, error: null, scores: [] });
    setComparison({
      loading: false,
      error: null,
      scores: workspace.scores.filter(
        (score) => score.contestant_id === contestant.id,
      ),
    });
  };
  const assistance = async () => {
    try {
      await workspace.requestAssistance();
      toast.success(
        workspace.assistancePending
          ? "Assistance request cancelled"
          : "Your assistance request was sent",
      );
    } catch {
      toast.error(
        "Your request could not be sent. Contact event staff directly.",
      );
    }
  };
  const toggleFullscreen = async () => {
    setToolsOpen(false);
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await scope.current.requestFullscreen();
    } catch {
      toast.error("Full screen is unavailable in this browser.");
    }
  };
  const discard = async () => {
    setToolsOpen(false);
    if (
      await confirmAction({
        title: "Discard your changes?",
        description:
          "Remove unsaved input for this contestant. Previously saved scores remain.",
        label: "Discard changes",
      })
    )
      workspace.discard();
  };
  const tools = [
    ...(!hidden
      ? [
          {
            label: "Review scorecard",
            icon: ListChecks,
            action: () => openPanel("scorecard"),
            disabled: !contestant,
          },
          {
            label: "Scoring criteria guide",
            icon: BookOpen,
            action: () => openPanel("guide"),
          },
          {
            label: "Private notes",
            icon: StickyNote,
            action: () => openPanel("notes"),
            disabled: !contestant,
          },
          {
            label: "My submitted scores",
            icon: BarChart3,
            action: showComparison,
            disabled: !contestant,
          },
        ]
      : []),
    {
      label: hidden ? "Show scoring screen" : "Hide scoring screen",
      icon: hidden ? Eye : EyeOff,
      action: () => {
        setHidden(!hidden);
        setToolsOpen(false);
        setPanel(null);
        setDrawerOpen(false);
      },
    },
    {
      label: "Panel settings",
      icon: Settings,
      action: () => openPanel("settings"),
    },
    ...(typeof document.documentElement.requestFullscreen === "function"
      ? [
          {
            label: fullscreen ? "Exit full screen" : "Enter full screen",
            icon: fullscreen ? Minimize2 : Maximize2,
            action: toggleFullscreen,
          },
        ]
      : []),
    ...(!hidden && workspace.dirty
      ? [
          {
            label: "Discard changes",
            icon: RotateCcw,
            action: discard,
            disabled: workspace.saving,
          },
        ]
      : []),
  ];
  const menuKeys = (event) => {
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const items = [
      ...menu.current.querySelectorAll('[role="menuitem"]:not(:disabled)'),
    ];
    const index = items.indexOf(document.activeElement);
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) %
            items.length;
    items[next]?.focus();
  };
  const saveDisabled =
    workspace.isLocked ||
    !workspace.complete ||
    !workspace.dirty ||
    workspace.saving;
  const status = workspace.saving
    ? "Saving..."
    : workspace.needsReview
      ? "Needs review"
      : workspace.pending
        ? "Pending server save"
        : workspace.dirty
          ? workspace.storageError
            ? "Draft in this page"
            : workspace.persisting
              ? "Saving device draft…"
              : "Draft on this device"
          : workspace.savedAt
            ? `${workspace.autosaved ? "Autosaved" : "Saved"} at ${workspace.savedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
            : contestant && isSaved(contestant)
              ? "Scores saved"
              : `${enteredCount} of ${allCriteria.length} criteria entered`;

  if (workspace.loading || (!workspace.judge && workspace.error))
    return (
      <div className="judge-stage judge-stage-loading">
        <header className="judge-stage-topbar">
          <Brand />
        </header>
        <main className="judge-loading-state">
          <DataState
            loading={workspace.loading}
            error={workspace.error}
            onRetry={workspace.refresh}
          />
          {workspace.error && (
            <p className="judge-panel-note text-center">{workspace.error}</p>
          )}
        </main>
      </div>
    );
  return (
    <div
      ref={scope}
      className={`judge-stage ${hidden ? "is-private" : ""}`}
      data-reduced-effects={reducedEffects || undefined}
    >
      <a href="#judge-content" className="skip-link">
        Skip to scoring
      </a>
      <div className="judge-stage-backdrop" aria-hidden="true">
        <div className="judge-stage-wash" />
      </div>
      <header className="judge-stage-topbar">
        <Brand />
        <div className="judge-stage-session">
          <span className="judge-session-name" title={workspace.judge?.name}>
            {workspace.judge?.name}
          </span>
          <LiveIndicator />
          <button
            className={`judge-assistance-button ${workspace.assistancePending ? "is-pending" : ""}`}
            type="button"
            onClick={() => {
              setToolsOpen(false);
              openPanel("help");
            }}
            aria-label={
              workspace.assistancePending
                ? "Assistance requested"
                : "Get assistance"
            }
            aria-haspopup="dialog"
            disabled={workspace.assistanceBusy}
          >
            <HelpCircle size={18} />
            <span>
              {workspace.assistancePending
                ? "Help requested"
                : "Get assistance"}
            </span>
          </button>
          <div className="judge-menu" ref={menu}>
            <button
              ref={menuButton}
              className="judge-menu-button"
              aria-label="Settings"
              aria-haspopup="menu"
              aria-expanded={toolsOpen}
              aria-controls={toolsOpen ? "judge-menu-items" : undefined}
              onClick={() => setToolsOpen(!toolsOpen)}
            >
              <Settings size={19} />
              <span>Settings</span>
            </button>
            {toolsOpen && (
              <div
                className="judge-menu-items"
                id="judge-menu-items"
                role="menu"
                aria-label="Judge settings"
                onKeyDown={menuKeys}
              >
                {tools.map(({ label, icon: Icon, action, disabled }) => (
                  <button
                    key={label}
                    role="menuitem"
                    disabled={disabled}
                    onClick={action}
                  >
                    <Icon size={17} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </header>
      {hidden ? (
        <main className="judge-privacy-state" id="judge-content">
          <EyeOff size={27} />
          <h1>Your scoring screen is hidden</h1>
          <p>Your scores and notes stay in place.</p>
          <Button onClick={() => setHidden(false)}>Show scoring screen</Button>
        </main>
      ) : (
        <main className="judge-stage-main" id="judge-content" tabIndex={-1}>
          <section className="judge-workflow" aria-label="Score entry">
            <div className="judge-stage-heading">
              <p>
                {workspace.round?.name ||
                  workspace.settings.round_name ||
                  "Current round"}
              </p>
              {categories.length > 1 ? (
                <label className="judge-category-picker">
                  Category
                  <select
                    value={category?.id || ""}
                    onChange={(event) => {
                      setCategoryId(event.target.value);
                      setCriterionId(null);
                    }}
                  >
                    {categories.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.name}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <h2>{category?.name || "Judge workspace"}</h2>
              )}
            </div>
            {workspace.error && (
              <div className="judge-stage-alert" role="alert">
                Unable to refresh. Your input is retained.
                <button onClick={workspace.refresh}>Retry</button>
              </div>
            )}
            <div
              className="judge-roster-divisions"
              role="group"
              aria-label="Candidate division"
            >
              {["Male", "Female", "Other"]
                .filter((sex) =>
                  workspace.contestants.some(
                    (item) =>
                      String(item.sex).toLowerCase() === sex.toLowerCase(),
                  ),
                )
                .map((sex) => (
                  <button
                    key={sex}
                    type="button"
                    aria-pressed={
                      String(contestant?.sex).toLowerCase() ===
                      sex.toLowerCase()
                    }
                    disabled={workspace.saving}
                    onClick={() => {
                      const first = sameDivisionContestants(
                        workspace.contestants,
                        { sex },
                      )[0];
                      if (first) {
                        workspace.setSelectedId(first.id);
                        setDivision(sex);
                      }
                    }}
                  >
                    {sex} candidates
                  </button>
                ))}
            </div>
            {workspace.storageError && (
              <div className="judge-stage-alert" role="alert">
                {workspace.storageError}
                <button onClick={workspace.exportPending}>
                  Export pending scores
                </button>
              </div>
            )}
            {workspace.pendingCount > 0 && (
              <div className="judge-stage-alert" role="status">
                {workspace.pendingCount} scorecard(s) awaiting reconciliation.{" "}
                <button onClick={workspace.exportPending}>
                  Export pending scores
                </button>
              </div>
            )}
            {workspace.needsReview && (
              <div className="judge-stage-alert" role="alert">
                Access or saved scores changed. Compare your retained input with
                your submitted scores before resubmitting.
                <button
                  onClick={async () => {
                    await workspace.refresh();
                    if (
                      await confirmAction({
                        title: "Resubmit this retained draft?",
                        description:
                          "Your input will replace this judge's current server scorecard. Confirm the displayed round, criteria, and scores with event staff.",
                        label: "Use this draft",
                      })
                    )
                      await workspace.review();
                  }}
                >
                  Review retained draft
                </button>
              </div>
            )}
            {workspace.isLocked && (
              <p className="judge-stage-alert" role="status">
                {workspace.judge?.active
                  ? "Scoring is locked. Saved scores remain available."
                  : "Your judge access is deactivated. Contact the admin."}
              </p>
            )}
            {!contestant ? (
              <DataState
                title="Your contestants will appear here"
                description="The admin needs to add the roster before scoring can begin."
              />
            ) : !criterion ? (
              <DataState
                title="No criteria for this round"
                description="Ask the admin to check your assignments."
              />
            ) : (
              <>
                <JudgeCriterionSelector
                  criteria={criteria}
                  selectedId={criterion.id}
                  disabled={workspace.saving}
                  onSelect={setCriterionId}
                  states={workspace.criterionStates}
                />
                <JudgeScoreControl
                  criterion={criterion}
                  value={workspace.values[criterion.id]}
                  disabled={workspace.isLocked || workspace.saving}
                  onChange={(value) => workspace.setValue(criterion.id, value)}
                />
              </>
            )}
          </section>
          {contestant && (
            <aside
              className="judge-stage-identity"
              aria-label="Current contestant"
            >
              <Portrait
                contestant={contestant}
                className="judge-stage-portrait"
              />
              <div className="judge-identity-caption">
                <span className="judge-contestant-index">
                  Contestant {contestant.sex?.[0] || "C"}-
                  {String(contestant.number).padStart(2, "0")}
                </span>
                <h1>{contestant.name}</h1>
                <p className="judge-identity-details">
                  {[
                    contestant.sex,
                    contestant.age ? `${contestant.age} years old` : null,
                  ]
                    .filter(Boolean)
                    .join(" / ")}
                </p>
                <p className="judge-identity-college">
                  {contestant.college || "University of Makati"}
                </p>
              </div>
            </aside>
          )}
        </main>
      )}
      {!hidden && (
        <footer className="judge-actionbar">
          <button
            className="judge-contestants-button"
            onClick={() => setDrawerOpen(true)}
            aria-haspopup="dialog"
            disabled={workspace.saving}
          >
            <Users size={17} />
            <span>Contestants</span>
            <small>
              {contestantPosition + 1}/{divisionContestants.length}{" "}
              {contestant?.sex}
            </small>
          </button>
          <div className="judge-save-actions">
            <Button onClick={save} disabled={saveDisabled}>
              {workspace.saving ? (
                <Loader2 size={16} className="animate-spin" />
              ) : (
                <Save size={16} />
              )}
              Save scores
            </Button>
            <div
              className="judge-action-status"
              role="status"
              aria-live="polite"
            >
              {status}
            </div>
          </div>
          <button
            type="button"
            className="judge-next-button"
            disabled={!nextContestant || workspace.saving}
            aria-label={
              nextContestant
                ? `Next contestant: ${nextContestant.name}`
                : "Last contestant"
            }
            title={
              nextContestant
                ? `Next contestant: ${nextContestant.name}. Your drafts are retained.`
                : `You have reached the last ${contestant?.sex?.toLowerCase() || ""} contestant.`
            }
            onClick={() => {
              if (nextContestant && !workspace.saving)
                workspace.setSelectedId(nextContestant.id);
            }}
          >
            <span>
              <small>
                {nextContestant ? "Next contestant" : "Last contestant"}
              </small>
              <strong>{nextContestant?.name || "End of the roster"}</strong>
            </span>
            <ArrowRight size={18} />
          </button>
          {workspace.saveError && (
            <p className="judge-save-error" role="alert">
              {workspace.saveError} Your input is retained.
            </p>
          )}
        </footer>
      )}
      <JudgeContestantDrawer
        open={drawerOpen && !hidden}
        onClose={() => setDrawerOpen(false)}
        contestants={workspace.contestants}
        selectedId={workspace.selectedId}
        onSelect={(id) => {
          workspace.setSelectedId(id);
          setDrawerOpen(false);
        }}
        isSaved={isSaved}
        disabled={workspace.saving}
        reducedEffects={reducedEffects}
        division={division}
        setDivision={setDivision}
        search={search}
        setSearch={setSearch}
      />
      <JudgePanels
        mode={panel}
        onClose={closePanel}
        workspace={workspace}
        notes={notes}
        reducedEffects={reducedEffects}
        systemReducedMotion={systemReducedMotion}
        onReduceEffects={setMotionPreference}
        onSave={save}
        onAssistance={assistance}
        comparison={comparison}
        onRetryComparison={showComparison}
      />
      {confirmationDialog}
    </div>
  );
}
