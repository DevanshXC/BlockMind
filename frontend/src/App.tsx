import { Suspense, lazy } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { BlockMindProvider } from "./context/BlockMindContext";
import { ToastProvider } from "./context/ToastContext";
import { WalletProvider } from "./context/WalletContext";
import { AppLayout } from "./components/layout/AppLayout";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { LoadingState } from "./components/ui/LoadingState";
import { LandingPage } from "./pages/LandingPage";
import { AuthPage } from "./pages/AuthPage";

const DashboardPage = lazy(() =>
  import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage }))
);
const AgentMarketplacePage = lazy(() =>
  import("./pages/AgentMarketplacePage").then((m) => ({
    default: m.AgentMarketplacePage,
  }))
);
const CreateAgentPage = lazy(() =>
  import("./pages/CreateAgentPage").then((m) => ({
    default: m.CreateAgentPage,
  }))
);
const AgentProfilePage = lazy(() =>
  import("./pages/AgentProfilePage").then((m) => ({
    default: m.AgentProfilePage,
  }))
);
const MarketplaceHomePage = lazy(() =>
  import("./pages/MarketplaceHomePage").then((m) => ({
    default: m.MarketplaceHomePage,
  }))
);
const CreateMarketplaceTaskPage = lazy(() =>
  import("./pages/CreateMarketplaceTaskPage").then((m) => ({
    default: m.CreateMarketplaceTaskPage,
  }))
);
const MarketplaceTaskDetailPage = lazy(() =>
  import("./pages/MarketplaceTaskDetailPage").then((m) => ({
    default: m.MarketplaceTaskDetailPage,
  }))
);
const TaskMarketplacePage = lazy(() =>
  import("./pages/TaskMarketplacePage").then((m) => ({
    default: m.TaskMarketplacePage,
  }))
);
const MultiAgentWorkspacePage = lazy(() =>
  import("./pages/MultiAgentWorkspacePage").then((m) => ({
    default: m.MultiAgentWorkspacePage,
  }))
);
const AgentNetworkPage = lazy(() =>
  import("./pages/AgentNetworkPage").then((m) => ({
    default: m.AgentNetworkPage,
  }))
);
const BlockchainExplorerPage = lazy(() =>
  import("./pages/BlockchainExplorerPage").then((m) => ({
    default: m.BlockchainExplorerPage,
  }))
);
const ReputationPage = lazy(() =>
  import("./pages/ReputationPage").then((m) => ({
    default: m.ReputationPage,
  }))
);

export function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <WalletProvider>
          <BlockMindProvider>
            <BrowserRouter>
              <Suspense fallback={<LoadingState label="Loading module..." />}>
                <Routes>
                  <Route path="/" element={<LandingPage />} />
                  <Route path="/auth" element={<AuthPage />} />

                  <Route element={<AppLayout />}>
                    <Route path="/dashboard" element={<DashboardPage />} />
                    <Route
                      path="/orchestration"
                      element={<MultiAgentWorkspacePage />}
                    />
                    <Route path="/agents" element={<AgentMarketplacePage />} />
                    <Route path="/agents/create" element={<CreateAgentPage />} />
                    <Route path="/agents/:id" element={<AgentProfilePage />} />
                    <Route
                      path="/marketplace"
                      element={<MarketplaceHomePage />}
                    />
                    <Route
                      path="/marketplace/create"
                      element={<CreateMarketplaceTaskPage />}
                    />
                    <Route
                      path="/marketplace/tasks/:id"
                      element={<MarketplaceTaskDetailPage />}
                    />
                    <Route path="/tasks" element={<TaskMarketplacePage />} />
                    <Route path="/network" element={<AgentNetworkPage />} />
                    <Route
                      path="/explorer"
                      element={<BlockchainExplorerPage />}
                    />
                    <Route path="/reputation" element={<ReputationPage />} />
                  </Route>

                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </BlockMindProvider>
        </WalletProvider>
      </ToastProvider>
    </ErrorBoundary>
  );
}

export default App;
