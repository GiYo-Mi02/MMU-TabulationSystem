import { useCallback, useEffect, useState } from "react";
import { request } from "@/lib/supabase";
import StatusBadge from "./StatusBadge";
export default function LiveIndicator() {
  const [state, setState] = useState("checking");
  const check = useCallback(async () => {
    try {
      await request("/health", {signal: AbortSignal.timeout(5000)});
      setState("connected");
    } catch {
      setState("disconnected");
    }
  }, []);
  useEffect(() => {
    check();
    const timer = setInterval(check, 15000);
    window.addEventListener("online", check);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", check);
    };
  }, [check]);
  return (
    <span
      role="status"
      aria-live="polite"
      title="Connection to the local event server and PostgreSQL"
    >
      <StatusBadge
        tone={
          state === "connected"
            ? "success"
            : state === "disconnected"
              ? "danger"
              : "neutral"
        }
      >
        {state === "connected"
          ? "Server connected"
          : state === "disconnected"
            ? "Connection lost"
            : "Connecting"}
      </StatusBadge>
    </span>
  );
}
