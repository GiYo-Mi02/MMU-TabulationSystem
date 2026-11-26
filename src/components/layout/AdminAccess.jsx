import { useEffect, useState } from "react";
import { request } from "@/lib/supabase";
import Brand from "@/components/ui/Brand";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import DataState from "@/components/ui/DataState";
export default function AdminAccess({ children }) {
  const [state, setState] = useState("checking"),
    [error, setError] = useState(null),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    request("/admin/session").then(
      () => setState("ready"),
      () => setState("login"),
    );
  }, []);
  if (state === "checking") return <DataState loading />;
  if (state === "ready") return children;
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <section className="ui-card border bg-card p-8 w-full max-w-md space-y-6">
        <Brand />
        <div>
          <h1 className="section-title">Event administrator</h1>
          <p className="section-description">
            Sign in to this local tabulation server.
          </p>
        </div>
        <form
          className="space-y-4"
          onSubmit={async (event) => {
            event.preventDefault();
            setBusy(true);
            setError(null);
            const form = new FormData(event.currentTarget);
            try {
              await request("/admin/login", {
                method: "POST",
                body: {
                  username: form.get("username"),
                  password: form.get("password"),
                },
              });
              setState("ready");
            } catch (err) {
              setError(err.message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="block">
            Username
            <Input
              name="username"
              autoComplete="username"
              required
              defaultValue="admin"
            />
          </label>
          <label className="block">
            Password
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
          {error && (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          )}
          <Button type="submit" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </Button>
        </form>
      </section>
    </main>
  );
}
