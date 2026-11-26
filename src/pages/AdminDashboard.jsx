import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import {
  Users,
  UserCheck,
  TrendingUp,
  Edit3,
  ArrowUpRight,
  Monitor,
  CheckCircle,
  ClipboardList,
} from "lucide-react";
import PageHeading from "@/components/ui/PageHeading";
import DataState from "@/components/ui/DataState";
import StatusBadge from "@/components/ui/StatusBadge";

const actions = [
  {
    title: "Build the competition",
    description: "Rounds, category weights, and scoring criteria.",
    icon: Edit3,
    path: "/admin/competition",
  },
  {
    title: "Prepare your contestants",
    description: "Manage the roster, details, and portraits.",
    icon: Users,
    path: "/admin/contestants",
  },
  {
    title: "Set up the judging panel",
    description: "Judge links and round/category assignments.",
    icon: UserCheck,
    path: "/admin/judges",
  },
  {
    title: "Follow the live scores",
    description: "Monitor submissions and current standings.",
    icon: TrendingUp,
    path: "/admin/leaderboard",
  },
];

export default function AdminDashboard() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const refresh = useCallback(async () => {
    try {
      const results = await Promise.all([
        supabase.from("judges").select("id, active"),
        supabase.from("contestants").select("id"),
        supabase
          .from("contestant_scores")
          .select("id", { count: "exact", head: true }),
        supabase
          .from("contestant_scores")
          .select(
            "*, judges:judge_id(name), contestants:contestant_id(name, number), criteria:criterion_id(name)",
          )
          .order("created_at", { ascending: false })
          .limit(10),
        supabase.from("settings").select("key,value"),
        supabase
          .from("assistance_requests")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
      ]);
      const failure = results.find((result) => result.error);
      if (failure) throw failure.error;
      const [judges, contestants, scores, activity, settings, assistance] =
        results;
      const config = Object.fromEntries(
        settings.data.map((item) => [item.key, item.value]),
      );
      setData({
        judges: judges.data,
        contestants: contestants.data.length,
        scoreCount: scores.count || 0,
        activity: activity.data,
        config,
        pending: assistance.count || 0,
      });
      setError(null);
    } catch (err) {
      setError(err.message);
    }
  }, []);
  useEffect(() => {
    refresh();
    const channel = supabase
      .channel("dashboard-updates")
      .on("postgres_changes", { event: "*", schema: "public" }, refresh)
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [refresh]);

  const stats = [
    {
      label: "Contestants",
      value: data?.contestants,
      detail: "Registered for the competition",
      icon: Users,
    },
    {
      label: "Active judges",
      value: data?.judges.filter((judge) => judge.active).length,
      detail: `${data?.judges.length || 0} judges in the panel`,
      icon: UserCheck,
    },
    {
      label: "Scores recorded",
      value: data?.scoreCount,
      detail: "Individual criterion scores",
      icon: ClipboardList,
    },
    {
      label: "Assistance requests",
      value: data?.pending,
      detail: "Awaiting an admin response",
      icon: CheckCircle,
    },
  ];
  const seen = new Set();
  const activity = (data?.activity || [])
    .filter((score) => {
      const key = `${score.judge_id}-${score.contestant_id}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 5);
  return (
    <div>
      <PageHeading
        title="The stage is yours."
        description="Your competition, your panel, and every score — together in one workspace."
      >
        <Link
          to="/leaderboard"
          target="_blank"
          rel="noopener noreferrer"
          className="ui-button inline-flex items-center gap-2 border border-border bg-card px-4 py-3 rounded-md text-sm"
        >
          <Monitor size={16} />
          Audience display
          <ArrowUpRight size={14} />
        </Link>
      </PageHeading>
      {error && (
        <div className="inline-alert" role="alert">
          The workspace could not refresh.{" "}
          {data && "Showing the last loaded data."}
          <button onClick={refresh} className="underline ml-auto">
            Retry
          </button>
        </div>
      )}
      {!data && <DataState loading={!error} error={error} onRetry={refresh} />}
      {data && (
        <>
          <div className="metric-grid" data-reveal>
            {stats.map(({ label, value, detail, icon: Icon }) => (
              <div className="metric" key={label}>
                <div className="metric-label">
                  {label}
                  <Icon size={17} />
                </div>
                <div className="metric-value">{value.toLocaleString()}</div>
                <p className="metric-detail">{detail}</p>
              </div>
            ))}
          </div>
          <div className="dashboard-grid">
            <section data-reveal>
              <h2 className="section-title">
                A well-prepared event starts here
              </h2>
              <p className="section-description">
                Move from setup to the final standings.
              </p>
              <div className="workflow-list">
                {actions.map(({ title, description, icon: Icon, path }) => (
                  <Link className="workflow-link" key={path} to={path}>
                    <span className="workflow-icon">
                      <Icon size={20} />
                    </span>
                    <div>
                      <strong>{title}</strong>
                      <p>{description}</p>
                    </div>
                    <ArrowUpRight size={18} />
                  </Link>
                ))}
              </div>
            </section>
            <section data-reveal>
              <div className="flex items-center justify-between gap-3">
                <h2 className="section-title">Latest submissions</h2>
                <StatusBadge
                  tone={data.config.is_locked === "true" ? "danger" : "success"}
                >
                  {data.config.is_locked === "true"
                    ? "Scoring locked"
                    : "Scoring open"}
                </StatusBadge>
              </div>
              <p className="section-description">
                {data.config.round_name || "Current competition"}
              </p>
              {activity.length === 0 ? (
                <DataState
                  title="Ready for the first score"
                  description="Submissions will appear here as your judges begin scoring."
                />
              ) : (
                <div className="activity-list">
                  {activity.map((score) => (
                    <div className="activity-item" key={score.id}>
                      <span className="activity-number">
                        {score.contestants?.number || "—"}
                      </span>
                      <div>
                        <strong>{score.judges?.name || "Judge"}</strong> scored{" "}
                        {score.contestants?.name || "a contestant"}
                        <p>
                          {score.criteria?.name || "Criterion"} · {score.score}{" "}
                          points
                        </p>
                      </div>
                      <time dateTime={score.created_at}>
                        {new Date(score.created_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </time>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
          <div className="event-note" data-reveal>
            <div>
              <h2>Make every mark count.</h2>
              <p>
                Review submissions before locking the round and exporting
                results.
              </p>
            </div>
            <Link
              to="/admin/results"
              className="ml-auto flex items-center gap-2 text-sm font-medium"
            >
              Review results
              <ArrowUpRight size={18} />
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
