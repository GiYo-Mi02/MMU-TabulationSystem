import { useMemo, useState } from "react";
import {
  Download,
  Lock,
  Unlock,
  ArrowUpRight,
  Search,
  Eye,
} from "lucide-react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import { downloadCSV } from "@/lib/csv";
import useStandings from "@/hooks/useStandings";
import useConfirmation from "@/hooks/useConfirmation";
import PageHeading from "@/components/ui/PageHeading";
import StatusBadge from "@/components/ui/StatusBadge";
import DataState from "@/components/ui/DataState";
import Portrait from "@/components/ui/Portrait";
import Modal from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export default function AdminStandings({ detailed = false }) {
  const data = useStandings();
  const [roundId, setRoundId] = useState("overall");
  const [division, setDivision] = useState("all");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const { confirmAction, confirmationDialog } = useConfirmation();
  const round = data.rounds.find((item) => item.id === roundId);
  const categories = data.categories.filter(
    (category) => !round || category.round_id === round.id,
  );
  const standings = round
    ? data.standings.rounds.find((item) => item.round.id === round.id)
    : data.standings.overall;
  const entries =
    (division === "all"
      ? standings?.rankings
      : standings?.byGender?.[division]) || [];
  const shown = entries.filter((entry) =>
    `${entry.contestant.name} ${entry.contestant.number}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const locked = data.settings.is_locked === "true";
  const received = entries.reduce(
    (sum, entry) => sum + entry.totalScoresReceived,
    0,
  );
  const expected = entries.reduce(
    (sum, entry) => sum + entry.expectedScores,
    0,
  );
  const categoryIndex = useMemo(
    () =>
      new Map(
        data.categories.flatMap((category) =>
          (category.criteria || []).map((criterion) => [
            criterion.id,
            { category, criterion },
          ]),
        ),
      ),
    [data.categories],
  );
  const toggleLock = async () => {
    if (
      !(await confirmAction({
        title: locked ? "Reopen scoring?" : "Lock scoring?",
        description: locked
          ? "Judges will be able to submit and update scores again."
          : "Judges will no longer be able to submit or update scores. Check that all expected submissions are received.",
        label: locked ? "Reopen scoring" : "Lock scoring",
      }))
    )
      return;
    setBusy(true);
    try {
      const { error } = await supabase
        .from("settings")
        .upsert(
          { key: "is_locked", value: String(!locked) },
          { onConflict: "key" },
        );
      if (error) throw error;
      toast.success(locked ? "Scoring reopened" : "Scoring locked");
      await data.refresh();
    } catch (err) {
      toast.error(err.message || "The lock status could not be changed");
    } finally {
      setBusy(false);
    }
  };
  const summaryExport = () => {
    const header = [
      "Rank",
      "Number",
      "Name",
      "Division",
      ...categories.map((category) => category.name),
      "Weighted total",
      "Completion",
      "Scores received",
    ];
    const rows = shown.map((entry) => [
      division === "all" ? entry.overallRank : entry.genderRank,
      entry.contestant.number,
      entry.contestant.name,
      entry.contestant.sex,
      ...categories.map((category) =>
        (
          entry.categoryBreakdown.find((item) => item.id === category.id)
            ?.weighted || 0
        ).toFixed(2),
      ),
      entry.totalWeightedScore.toFixed(2),
      `${entry.completionRate}%`,
      entry.totalScoresReceived,
    ]);
    downloadCSV(`mmu-results-${roundId}-${division}.csv`, [header, ...rows]);
  };
  const detailedExport = () => {
    const rows = data.scores.flatMap((score) => {
      const match = categoryIndex.get(score.criterion_id);
      const judge = data.judges.find((item) => item.id === score.judge_id);
      const contestant = data.contestants.find(
        (item) => item.id === score.contestant_id,
      );
      if (!match || !contestant) return [];
      return [
        [
          score.judge_id,
          judge?.name || "Unavailable judge",
          contestant.number,
          contestant.name,
          match.category.name,
          match.criterion.name,
          Number(score.score).toFixed(2),
          match.criterion.max_points,
          (
            (Number(score.score) / Number(match.criterion.max_points)) *
            100
          ).toFixed(2),
          score.created_at,
        ],
      ];
    });
    downloadCSV("mmu-judge-scores.csv", [
      [
        "Judge ID",
        "Judge",
        "Contestant no.",
        "Contestant",
        "Category",
        "Criterion",
        "Score",
        "Maximum",
        "Percentage",
        "Submitted at",
      ],
      ...rows,
    ]);
  };
  return (
    <div>
      <PageHeading
        title={detailed ? "Results & exports" : "Live scoreboard"}
        description={
          detailed
            ? "Review the recorded scores, inspect individual scorecards, and export your results."
            : "Follow every submission and see the competition take shape."
        }
      >
        <Button
          variant="outline"
          onClick={summaryExport}
          disabled={!shown.length || Boolean(data.error)}
        >
          <Download size={16} />
          Export standings
        </Button>
        <Link
          to="/leaderboard"
          target="_blank"
          rel="noopener noreferrer"
          className="icon-button"
          aria-label="Open audience display"
        >
          <ArrowUpRight size={18} />
        </Link>
      </PageHeading>
      <div className="flex items-center justify-between gap-4 flex-wrap mb-6">
        <StatusBadge tone={locked ? "danger" : "success"}>
          {locked ? "Scoring locked" : "Scoring open"}
        </StatusBadge>
        <Button
          variant="outline"
          disabled={busy || data.loading || Boolean(data.error)}
          onClick={toggleLock}
        >
          {locked ? <Unlock size={16} /> : <Lock size={16} />}
          {locked ? "Reopen scoring" : "Lock scoring"}
        </Button>
      </div>
      {data.error && (
        <div className="inline-alert" role="alert">
          Results could not refresh.{" "}
          {data.updatedAt && "Showing the last loaded scores."}
          <Button variant="outline" onClick={data.refresh}>
            Retry
          </Button>
        </div>
      )}
      {data.loading ? (
        <DataState loading />
      ) : (
        <>
          <div className="metric-grid" data-reveal>
            {[
              [
                "Contestants",
                data.contestants.length,
                "Registered in the competition",
              ],
              [
                "Active judges",
                data.judges.filter((judge) => judge.active).length,
                "In the judging panel",
              ],
              ["Recorded scores", data.scores.length, "Across the competition"],
              [
                "Complete scorecards",
                entries.filter((entry) => entry.completionRate === 100).length,
                `${entries.length} contestants with scores in this view`,
              ],
            ].map(([label, value, description]) => (
              <div className="metric" key={label}>
                <p className="metric-label">{label}</p>
                <div className="metric-value">{value}</div>
                <p className="metric-detail">{description}</p>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-4 flex-wrap mb-5">
            <label className="text-sm flex items-center gap-2">
              Round
              <select
                value={roundId}
                onChange={(event) => setRoundId(event.target.value)}
              >
                <option value="overall">Overall</option>
                {data.rounds.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="segmented-control" aria-label="Division filter">
              {[
                ["all", "All"],
                ["male", "Male"],
                ["female", "Female"],
                ["other", "Other"],
              ].map(([value, label]) => (
                <button
                  key={value}
                  aria-pressed={division === value}
                  onClick={() => setDivision(value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="relative ml-auto">
              <Search
                size={16}
                className="absolute left-3 top-3.5 text-muted-foreground"
              />
              <Input
                className="pl-9"
                aria-label="Search scored contestants"
                value={search}
                placeholder="Find a contestant"
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </div>
          <div className="ui-card border bg-card overflow-hidden">
            {!shown.length ? (
              <DataState
                title={
                  search
                    ? "No matching contestants"
                    : "Waiting for saved scores"
                }
                description={
                  search
                    ? "Try another name, number, or division."
                    : "Saved scores will appear here as judges submit. A missing score is different from zero."
                }
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full">
                  <caption className="sr-only">
                    {round?.name || "Overall"} competition standings
                  </caption>
                  <thead>
                    <tr>
                      <th className="p-4 text-left">Rank</th>
                      <th className="p-4 text-left">Contestant</th>
                      {categories.map((category) => (
                        <th className="p-4 text-right" key={category.id}>
                          {category.name}
                          <span className="block text-[10px] mt-1">
                            {category.percentage}% weight
                          </span>
                        </th>
                      ))}
                      <th className="p-4 text-right">Total</th>
                      <th className="p-4 text-right">Received / expected</th>
                      <th className="p-4">
                        <span className="sr-only">Inspect scorecard</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((entry) => (
                      <tr
                        className="border-t border-border"
                        key={entry.contestant.id}
                      >
                        <td className="p-4 font-semibold text-accent">
                          {division === "all"
                            ? entry.overallRank
                            : entry.genderRank}
                        </td>
                        <td className="p-4">
                          <div className="flex items-center gap-3">
                            <Portrait
                              contestant={entry.contestant}
                              className="w-10 h-12 rounded flex-shrink-0"
                            />
                            <div>
                              <button
                                className="font-medium hover:underline text-left"
                                onClick={() => setSelected(entry)}
                              >
                                {entry.contestant.name}
                              </button>
                              <p className="text-xs text-muted-foreground mt-1">
                                #{entry.contestant.number} ·{" "}
                                {entry.contestant.sex}
                              </p>
                            </div>
                          </div>
                        </td>
                        {categories.map((category) => (
                          <td
                            className="p-4 text-right tabular-nums"
                            key={category.id}
                          >
                            {(
                              entry.categoryBreakdown.find(
                                (item) => item.id === category.id,
                              )?.weighted || 0
                            ).toFixed(2)}
                          </td>
                        ))}
                        <td className="p-4 text-right font-semibold text-lg tabular-nums">
                          {entry.totalWeightedScore.toFixed(2)}
                        </td>
                        <td className="p-4 text-right">
                          <span className="tabular-nums">
                            {entry.totalScoresReceived} / {entry.expectedScores}
                          </span>
                          <p className="text-xs mt-1 text-muted-foreground">
                            {entry.completionRate}% complete
                          </p>
                        </td>
                        <td className="p-4">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setSelected(entry)}
                            aria-label={`Inspect ${entry.contestant.name}'s scores`}
                          >
                            <Eye size={17} />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-4">
            This view: {received} recorded / {expected} expected scores for
            contestants with submissions. Rankings may change while scoring is
            open.
          </p>
          {detailed && (
            <div className="mt-6 flex justify-between items-center gap-4 flex-wrap p-6 border border-border rounded-lg">
              <div>
                <h2 className="section-title">Individual judge scores</h2>
                <p className="section-description">
                  Export all recorded criterion scores across every round.
                </p>
              </div>
              <Button
                variant="outline"
                onClick={detailedExport}
                disabled={!data.scores.length || Boolean(data.error)}
              >
                <Download size={16} />
                Export detailed scores
              </Button>
            </div>
          )}
        </>
      )}
      <Modal
        isOpen={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={
          selected ? `${selected.contestant.name} · Scorecards` : "Scorecards"
        }
        size="xl"
      >
        {selected &&
          data.judges
            .filter((judge) =>
              data.scores.some(
                (score) =>
                  score.judge_id === judge.id &&
                  score.contestant_id === selected.contestant.id &&
                  categories.some((category) =>
                    category.criteria.some(
                      (criterion) => criterion.id === score.criterion_id,
                    ),
                  ),
              ),
            )
            .map((judge) => (
              <section className="mb-7" key={judge.id}>
                <h3 className="text-xl font-semibold mb-3">{judge.name}</h3>
                {categories.map((category) => (
                  <div className="mb-4" key={category.id}>
                    <h4 className="text-sm font-semibold border-b border-border pb-2 mb-2">
                      {category.name}
                    </h4>
                    {category.criteria.map((criterion) => (
                      <div
                        key={criterion.id}
                        className="flex justify-between text-sm py-1.5 gap-4"
                      >
                        <span className="text-muted-foreground">
                          {criterion.name}
                        </span>
                        <span className="tabular-nums">
                          {data.scores.find(
                            (score) =>
                              score.judge_id === judge.id &&
                              score.contestant_id === selected.contestant.id &&
                              score.criterion_id === criterion.id,
                          )?.score ?? "—"}{" "}
                          / {criterion.max_points}
                        </span>
                      </div>
                    ))}
                  </div>
                ))}
              </section>
            ))}
      </Modal>
      {confirmationDialog}
    </div>
  );
}
