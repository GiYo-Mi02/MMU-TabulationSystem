import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
const initial = {
  contestants: [],
  categories: [],
  rounds: [],
  judges: [],
  scores: [],
  roundAssignments: [],
  categoryAssignments: [],
  settings: {},
  standings: { overall: { rankings: [], byGender: {} }, rounds: [] },
};
export default function useStandings() {
  const [data, setData] = useState(initial),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(null),
    [updatedAt, setUpdatedAt] = useState(null);
  const alive = useRef(true),
    requestVersion = useRef(0);
  const refresh = useCallback(async () => {
    const version = ++requestVersion.current;
    try {
      const publicView = ["/leaderboard", "/ranking"].includes(
        window.location.pathname,
      );
      const next = await supabase.standings(publicView);
      if (!alive.current || version !== requestVersion.current) return;
      setData(next);
      setError(null);
      setUpdatedAt(new Date());
    } catch (err) {
      if (alive.current && version === requestVersion.current)
        setError(err.message);
    } finally {
      if (alive.current && version === requestVersion.current)
        setLoading(false);
    }
  }, []);
  useEffect(() => {
    alive.current = true;
    refresh();
    let timer;
    const channel = supabase
      .channel("standings")
      .on("postgres_changes", {}, () => {
        clearTimeout(timer);
        timer = setTimeout(refresh, 150);
      })
      .subscribe();
    return () => {
      alive.current = false;
      ++requestVersion.current;
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [refresh]);
  return { ...data, loading, error, updatedAt, refresh };
}
