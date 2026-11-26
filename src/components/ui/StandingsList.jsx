import Portrait from "./Portrait";
import DataState from "./DataState";

export default function StandingsList({ entries = [], onSelect }) {
  if (!entries.length)
    return (
      <DataState
        title="Waiting for saved scores"
        description="Contestants will appear as judges submit their scorecards."
      />
    );
  return (
    <ol>
      {entries.map((entry, index) => (
        <li key={entry.contestant.id} className="standings-row">
          <span className="standings-rank">
            {String(
              entry.genderRank || entry.overallRank || index + 1,
            ).padStart(2, "0")}
          </span>
          <Portrait contestant={entry.contestant} />
          <div className="standings-name">
            {onSelect ? (
              <button
                className="text-left underline-offset-4 hover:underline"
                onClick={() => onSelect(entry)}
              >
                <strong>{entry.contestant.name}</strong>
              </button>
            ) : (
              <strong>{entry.contestant.name}</strong>
            )}
            <small>
              #{entry.contestant.number} ·{" "}
              {entry.contestant.college || entry.contestant.sex}
            </small>
          </div>
          <span className="standings-score">
            {entry.totalWeightedScore.toFixed(2)}
          </span>
        </li>
      ))}
    </ol>
  );
}
