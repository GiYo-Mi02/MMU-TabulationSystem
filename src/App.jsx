import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import { Toaster } from "sonner";
import { lazy, Suspense } from "react";
import RouteBoundary from "./components/ui/RouteBoundary";
import DataState from "./components/ui/DataState";
import { ThemeProvider } from "./contexts/ThemeContext";
import AdminLayout from "./components/layout/AdminLayout";
import AdminAccess from "./components/layout/AdminAccess";
const ContestantsList = lazy(
  () => import("./components/admin/ContestantsList"),
);
const JudgesList = lazy(() => import("./components/admin/JudgesList"));
const ResultsBoard = lazy(() => import("./components/admin/ResultsBoard"));
const SettingsPanel = lazy(() => import("./components/admin/SettingsPanel"));
const AdminDashboard = lazy(() => import("./pages/AdminDashboard"));
const AdminAssistance = lazy(() => import("./pages/AdminAssistance"));
const AdminCompetitionEditor = lazy(
  () => import("./pages/AdminCompetitionEditor"),
);
const AdminLeaderboardDynamic = lazy(
  () => import("./pages/AdminLeaderboardDynamic"),
);
const JudgePageNew = lazy(() => import("./pages/JudgePageNew"));
const PublicLeaderboard = lazy(() => import("./pages/PublicLeaderboard"));
const RankingPage = lazy(() => import("./pages/RankingPage"));

function App() {
  return (
    <ThemeProvider>
      <Router>
        <Toaster position="top-center" richColors />
        <RouteBoundary>
          <Suspense fallback={<DataState loading />}>
            <Routes>
              {/* Admin Routes with Layout */}
              <Route
                path="/admin"
                element={
                  <AdminAccess>
                    <AdminLayout />
                  </AdminAccess>
                }
              >
                <Route index element={<AdminDashboard />} />
                <Route path="contestants" element={<ContestantsList />} />
                <Route path="judges" element={<JudgesList />} />
                <Route path="results" element={<ResultsBoard />} />
                <Route
                  path="leaderboard"
                  element={<AdminLeaderboardDynamic />}
                />
                <Route path="settings" element={<SettingsPanel />} />
                <Route path="assistance" element={<AdminAssistance />} />
                <Route
                  path="competition"
                  element={<AdminCompetitionEditor />}
                />
              </Route>

              {/* Judge Route (No Layout) */}
              <Route path="/judge/:token" element={<JudgePageNew />} />

              {/* Public Leaderboard (No Layout) */}
              <Route path="/leaderboard" element={<PublicLeaderboard />} />

              {/* Ranking Display (No Layout) */}
              <Route path="/ranking" element={<RankingPage />} />

              {/* Test Ranking (For debugging) */}
              <Route
                path="/test-ranking"
                element={<Navigate to="/ranking" replace />}
              />

              {/* Default redirect to admin */}
              <Route path="/" element={<Navigate to="/admin" replace />} />
              <Route
                path="*"
                element={
                  <DataState
                    title="Page not found"
                    description="Check the address or return to the admin workspace."
                  />
                }
              />
            </Routes>
          </Suspense>
        </RouteBoundary>
      </Router>
    </ThemeProvider>
  );
}

export default App;
