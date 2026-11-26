import { useState } from "react";
import { Lock, ArrowUpRight } from "lucide-react";
import Brand from "@/components/ui/Brand";
import LiveIndicator from "@/components/ui/LiveIndicator";
import StatusBadge from "@/components/ui/StatusBadge";
import DataState from "@/components/ui/DataState";
import Portrait from "@/components/ui/Portrait";
import StandingsList from "@/components/ui/StandingsList";
import useStandings from "@/hooks/useStandings";
import usePageMotion from "@/hooks/usePageMotion";

export default function PublicLeaderboard({ splitDivisions = false }) {
  const data = useStandings();
  const [roundId, setRoundId] = useState("overall");
  const [division, setDivision] = useState("all");
  const scope = usePageMotion(`${roundId}-${division}-${data.loading}`);
  const round = data.rounds.find((item) => item.id === roundId);
  const selected = round
    ? data.standings.rounds.find((item) => item.round.id === roundId)
    : data.standings.overall;
  const rankings =
    division === "all"
      ? selected?.rankings || []
      : selected?.byGender?.[division] || [];
  const visible = data.settings.scores_visible !== "false";
  const showResults = visible && !data.loading && !data.error;
  return (
    <div className="display-shell dark" ref={scope}>
      <header className="event-topbar">
        <Brand />
        <div className="flex items-center gap-3">
          <StatusBadge>Audience display</StatusBadge>
          <LiveIndicator />
        </div>
      </header>
      <main className="display-workspace">
        <div className="display-heading" data-reveal>
          <div>
            <h1>
              Excellence takes
              <br />
              <em>the stage.</em>
            </h1>
            <p>
              {splitDivisions
                ? "Division rankings"
                : "Live competition standings"}{" "}
              · University of Makati
            </p>
          </div>
          <div className="text-sm text-right">
            <p>{round?.name || "Overall standings"}</p>
            <p className="text-xs">
              {data.updatedAt
                ? `Updated ${data.updatedAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                : "Connecting to event data"}
            </p>
          </div>
        </div>
        <div className="display-filters" data-reveal>
          <label className="flex items-center gap-3 text-sm text-muted-foreground">
            Round
            <select
              value={roundId}
              onChange={(event) => setRoundId(event.target.value)}
            >
              <option value="overall">Overall standings</option>
              {data.rounds.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
          {!splitDivisions && (
            <div
              className="segmented-control"
              aria-label="Filter standings by division"
            >
              {[
                ["all", "All contestants"],
                ["male", "Male"],
                ["female", "Female"],
                ["other", "Other"],
              ]
                .filter(
                  ([value]) =>
                    value !== "other" || selected?.byGender?.other?.length,
                )
                .map(([value, label]) => (
                  <button
                    aria-pressed={division === value}
                    key={value}
                    onClick={() => setDivision(value)}
                  >
                    {label}
                  </button>
                ))}
            </div>
          )}
        </div>
        {!visible ? (
          <DataState
            title="The next moment is on its way."
            description="Tabulation is in progress. Results will appear when the event admin makes them visible."
          >
            <Lock size={24} />
          </DataState>
        ) : data.loading || data.error ? (
          <DataState
            loading={data.loading}
            error={data.error}
            onRetry={data.refresh}
          />
        ) : null}
        {showResults &&
          (splitDivisions ? (
            <div className="grid md:grid-cols-2 gap-10">
              {["male", "female", "other"]
                .filter(
                  (gender) =>
                    gender !== "other" || selected?.byGender?.other?.length,
                )
                .map((gender) => (
                  <section key={gender} data-reveal>
                    <h2 className="section-title capitalize border-b border-border pb-4">
                      {gender} division
                    </h2>
                    <StandingsList
                      entries={selected?.byGender?.[gender] || []}
                    />
                  </section>
                ))}
            </div>
          ) : (
            <>
              {rankings.length > 0 && (
                <section
                  className="podium-grid"
                  aria-label="Leading contestants"
                >
                  {rankings.slice(0, 3).map((entry, index) => (
                    <article
                      className="podium-card"
                      key={entry.contestant.id}
                      data-reveal
                    >
                      <Portrait
                        contestant={entry.contestant}
                        data-portrait-motion
                      />
                      <span className="podium-rank">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <div>
                        <h2>{entry.contestant.name}</h2>
                        <p>
                          #{entry.contestant.number} ·{" "}
                          {entry.contestant.college || entry.contestant.sex}
                        </p>
                      </div>
                      <div className="podium-score">
                        <strong>{entry.totalWeightedScore.toFixed(2)}</strong>
                        <span>Weighted score</span>
                      </div>
                    </article>
                  ))}
                </section>
              )}
              <section data-reveal>
                <div className="flex justify-between items-center border-b border-border pb-4 mb-2">
                  <h2 className="section-title">Complete standings</h2>
                  <span className="text-xs text-muted-foreground">
                    {rankings.length} contestants
                  </span>
                </div>
                <StandingsList entries={rankings} />
              </section>
            </>
          ))}
      </main>
      <footer className="display-footer">
        <span>MMU · Every moment. Every mark.</span>
        <span className="inline-flex items-center gap-2">
          {data.settings.is_locked === "true"
            ? "Scoring locked"
            : "Live tabulation"}
          <ArrowUpRight size={13} />
        </span>
      </footer>
    </div>
  );
}
