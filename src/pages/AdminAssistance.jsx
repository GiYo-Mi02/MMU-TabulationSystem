import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCircle, Clock } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/lib/supabase";
import PageHeading from "@/components/ui/PageHeading";
import StatusBadge from "@/components/ui/StatusBadge";
import DataState from "@/components/ui/DataState";
import Modal from "@/components/ui/Modal";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

export default function AdminAssistance() {
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState("pending");
  const [resolving, setResolving] = useState(null);
  const [staff, setStaff] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(async () => {
    const { data, error: failure } = await supabase
      .from("assistance_requests")
      .select("*")
      .order("requested_at", { ascending: false });
    if (failure) setError(failure.message);
    else {
      setRequests(data);
      setError(null);
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    refresh();
    const channel = supabase
      .channel("assistance-requests-changes")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "assistance_requests" },
        refresh,
      )
      .subscribe();
    return () => supabase.removeChannel(channel);
  }, [refresh]);
  const update = async (request, status) => {
    setBusy(true);
    try {
      const { error: failure } = await supabase
        .from("assistance_requests")
        .update({
          status,
          resolved_at: new Date().toISOString(),
          ...(status === "resolved" ? { resolved_by: staff.trim() } : {}),
        })
        .eq("id", request.id);
      if (failure) throw failure;
      toast.success(
        status === "resolved"
          ? "Request marked as resolved"
          : "Request cancelled",
      );
      setResolving(null);
      setStaff("");
      await refresh();
    } catch {
      toast.error("Request could not be updated. Try again.");
    } finally {
      setBusy(false);
    }
  };
  const shown = requests.filter((request) => request.status === filter);
  return (
    <div>
      <PageHeading
        title="Judge assistance"
        description="Keep the panel moving. Respond to requests and record who helped."
      />
      <div className="segmented-control mb-6" aria-label="Request status">
        {[
          ["pending", "Pending"],
          ["resolved", "Resolved"],
          ["cancelled", "Cancelled"],
        ].map(([value, label]) => (
          <button
            key={value}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label} (
            {requests.filter((request) => request.status === value).length})
          </button>
        ))}
      </div>
      {error && (
        <div className="inline-alert" role="alert">
          Assistance requests could not refresh.
          <Button variant="outline" onClick={refresh}>
            Retry
          </Button>
        </div>
      )}
      {loading ? (
        <DataState loading />
      ) : !shown.length ? (
        <DataState
          title={
            error
              ? "Request status unavailable"
              : filter === "pending"
                ? "The panel is all clear."
                : "No requests in this view"
          }
          description={
            error
              ? "Reconnect to the server to see the latest requests."
              : filter === "pending"
                ? "New assistance requests from judges will appear here."
                : "Switch the status filter to see other requests."
          }
        />
      ) : (
        <div className="space-y-4">
          {shown.map((request) => (
            <article className="ui-card bg-card border p-6" key={request.id}>
              <div className="flex justify-between items-start gap-5 flex-wrap">
                <div>
                  <div className="flex items-center gap-3">
                    <span className="workflow-icon">
                      {filter === "pending" ? (
                        <Bell size={19} />
                      ) : (
                        <CheckCircle size={19} />
                      )}
                    </span>
                    <div>
                      <h2 className="text-xl font-semibold">
                        {request.judge_name}
                      </h2>
                      <p className="text-sm text-muted-foreground flex gap-2 items-center mt-1">
                        <Clock size={13} />
                        {new Date(request.requested_at).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </p>
                    </div>
                  </div>
                  {request.resolved_by && (
                    <p className="text-sm text-muted-foreground mt-4">
                      Resolved by {request.resolved_by}
                    </p>
                  )}
                </div>
                <div className="flex gap-3 items-center flex-wrap">
                  <StatusBadge
                    tone={filter === "pending" ? "danger" : "success"}
                  >
                    {filter}
                  </StatusBadge>
                  {filter === "pending" && (
                    <>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => update(request, "cancelled")}
                      >
                        Cancel request
                      </Button>
                      <Button
                        onClick={() => {
                          setResolving(request);
                          setStaff("");
                        }}
                        disabled={busy}
                      >
                        Resolve
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
      <Modal
        isOpen={Boolean(resolving)}
        onClose={() => !busy && setResolving(null)}
        title="Resolve assistance request"
        size="sm"
        footer={
          <div className="flex justify-end gap-3">
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setResolving(null)}
            >
              Back
            </Button>
            <Button
              disabled={!staff.trim() || busy}
              onClick={() => update(resolving, "resolved")}
            >
              {busy ? "Saving…" : "Mark resolved"}
            </Button>
          </div>
        }
      >
        <p className="text-sm text-muted-foreground mb-4">
          Record who helped {resolving?.judge_name}.
        </p>
        <label htmlFor="assistance-staff" className="text-sm block mb-2">
          Staff member name
        </label>
        <Input
          id="assistance-staff"
          autoComplete="name"
          value={staff}
          onChange={(event) => setStaff(event.target.value)}
        />
      </Modal>
    </div>
  );
}
