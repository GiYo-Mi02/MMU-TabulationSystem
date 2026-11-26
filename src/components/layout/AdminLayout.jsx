import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  LayoutDashboard,
  Users,
  UserCheck,
  Trophy,
  Settings,
  Menu,
  X,
  Bell,
  Sun,
  Moon,
  Edit3,
  TrendingUp,
  ArrowUpRight,
  ChevronRight,
} from "lucide-react";
import Brand from "@/components/ui/Brand";
import LiveIndicator from "@/components/ui/LiveIndicator";
import { supabase, request } from "@/lib/supabase";
import { toast } from "sonner";
import { useTheme } from "@/contexts/ThemeContext";
import usePageMotion from "@/hooks/usePageMotion";

const navigation = [
  { name: "Overview", href: "/admin", icon: LayoutDashboard },
  { name: "Competition", href: "/admin/competition", icon: Edit3 },
  { name: "Contestants", href: "/admin/contestants", icon: Users },
  { name: "Judges", href: "/admin/judges", icon: UserCheck },
  { name: "Live scoreboard", href: "/admin/leaderboard", icon: TrendingUp },
  { name: "Results & exports", href: "/admin/results", icon: Trophy },
  { name: "Judge assistance", href: "/admin/assistance", icon: Bell },
  { name: "Settings", href: "/admin/settings", icon: Settings },
];

export default function AdminLayout() {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const scope = usePageMotion(location.pathname);
  const menuButton = useRef(null);
  const sidebar = useRef(null);
  const current =
    navigation.find((item) => location.pathname === item.href) || navigation[0];

  useEffect(() => {
    let mounted = true;
    const refresh = async () => {
      const { count, error } = await supabase
        .from("assistance_requests")
        .select("id", { count: "exact", head: true })
        .eq("status", "pending");
      if (mounted && !error) setPendingCount(count || 0);
    };
    refresh();
    const channel = supabase
      .channel("admin-assistance-notifications")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "assistance_requests" },
        (payload) => {
          if (payload.eventType === "INSERT")
            toast(`${payload.new.judge_name} requested assistance`, {
              action: {
                label: "View requests",
                onClick: () => {
                  window.location.href = "/admin/assistance";
                },
              },
            });
          refresh();
        },
      )
      .subscribe();
    return () => {
      mounted = false;
      supabase.removeChannel(channel);
    };
  }, []);

  useEffect(() => {
    if (!sidebarOpen) return;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebar.current?.querySelector("button, a")?.focus();
    const onKey = (event) => {
      if (event.key === "Escape") {
        setSidebarOpen(false);
        menuButton.current?.focus();
      }
      if (event.key === "Tab") {
        const nodes = [...sidebar.current.querySelectorAll("a,button")].filter(
          (node) => node.getClientRects().length,
        );
        const first = nodes[0],
          last = nodes[nodes.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const onResize = () => {
      if (window.innerWidth > 900) setSidebarOpen(false);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.style.overflow = oldOverflow;
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
    };
  }, [sidebarOpen]);

  return (
    <div className="admin-shell">
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => {
            setSidebarOpen(false);
            menuButton.current?.focus();
          }}
        />
      )}
      <aside
        ref={sidebar}
        id="admin-navigation"
        className={`admin-sidebar ${sidebarOpen ? "is-open" : ""}`}
        aria-label="Administration"
        role={sidebarOpen ? "dialog" : undefined}
        aria-modal={sidebarOpen || undefined}
      >
        <div className="sidebar-brand">
          <Brand />
          <button
            className="mobile-menu icon-button mt-4"
            onClick={() => {
              setSidebarOpen(false);
              menuButton.current?.focus();
            }}
            aria-label="Close navigation"
          >
            <X size={18} />
          </button>
        </div>
        <p className="sidebar-caption">Event workspace</p>
        <nav aria-label="Admin navigation">
          {navigation.map(({ name, href, icon: Icon }) => (
            <NavLink
              key={href}
              to={href}
              end={href === "/admin"}
              className="nav-link"
              onClick={() => setSidebarOpen(false)}
            >
              <Icon size={18} />
              <span>{name}</span>
              {href.endsWith("assistance") && pendingCount > 0 && (
                <span
                  className="nav-count"
                  aria-label={`${pendingCount} pending requests`}
                >
                  {pendingCount}
                </span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <button
            className="sidebar-display"
            onClick={async () => {
              await request("/admin/logout", { method: "POST" });
              window.location.assign("/admin");
            }}
          >
            Sign out
          </button>
          <Link
            to="/leaderboard"
            target="_blank"
            rel="noopener noreferrer"
            className="sidebar-display"
          >
            <ArrowUpRight size={17} />
            Open audience display
          </Link>
          <div className="sidebar-signature">
            Every moment.
            <br />
            Every mark.<span>MMU · University of Makati</span>
          </div>
        </div>
      </aside>
      <div className="admin-main" inert={sidebarOpen ? "" : undefined}>
        <header className="admin-topbar">
          <div className="flex items-center gap-3">
            <button
              ref={menuButton}
              className="mobile-menu icon-button"
              onClick={() => setSidebarOpen(true)}
              aria-expanded={sidebarOpen}
              aria-controls="admin-navigation"
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <div className="breadcrumb">
              <span>Administration</span>
              <ChevronRight size={13} />
              <strong>{current.name}</strong>
            </div>
          </div>
          <div className="topbar-actions">
            <LiveIndicator />
            <button
              onClick={toggleTheme}
              className="icon-button"
              aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <Link
              to="/admin/assistance"
              className="icon-button relative"
              aria-label={`Judge assistance, ${pendingCount} pending`}
            >
              {pendingCount > 0 && (
                <span className="absolute -top-1 -right-1 rounded-full bg-primary text-white text-[10px] px-1.5">
                  {pendingCount}
                </span>
              )}
              <Bell size={17} />
            </Link>
            <span className="admin-avatar" aria-label="Admin workspace">
              AD
            </span>
          </div>
        </header>
        <main
          ref={scope}
          id="main-content"
          className="admin-workspace"
          tabIndex={-1}
        >
          <Outlet />
        </main>
        <footer className="admin-footer">
          <span>MMU · University of Makati</span>
          <span>Tabulation workspace</span>
        </footer>
      </div>
    </div>
  );
}
