import { useCallback, useEffect, useState } from "react";
import {
  Award,
  Blocks,
  CheckCircle2,
  Cpu,
  Link2,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import { useWallet } from "../context/WalletContext";
import {
  fetchBlockchainNetworkApi,
  fetchBlockchainTransactionsApi,
  fetchOnchainAgentsApi,
  fetchOnchainReputationApi,
  fetchOnchainTaskApi,
  registerAgentOnchainApi,
  registerTaskOnchainApi,
  verifyTaskOnchainApi,
} from "../services/api";
import type {
  BlockchainNetworkStatus,
  BlockchainTransactionRecord,
  OnchainAgentRecord,
  OnchainReputationRecord,
  OnchainTaskRecord,
} from "../types/blockmind";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { DataTable, type TableColumn } from "../components/ui/DataTable";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadingState } from "../components/ui/LoadingState";
import { StatCard } from "../components/ui/StatCard";
import { StatusBadge } from "../components/ui/StatusBadge";

export function BlockchainExplorerPage() {
  const { isAuthenticated, authLoading, tasks, refreshWorkspace } =
    useBlockMind();
  const {
    account,
    networkName: walletNet,
    isSupportedNetwork,
    connectWallet,
    registerAgentWithMetaMask,
    createTaskWithMetaMask,
  } = useWallet();
  const { showToast } = useToast();

  const [network, setNetwork] = useState<BlockchainNetworkStatus | null>(null);
  const [onchainAgents, setOnchainAgents] = useState<OnchainAgentRecord[]>([]);
  const [onchainTasks, setOnchainTasks] = useState<OnchainTaskRecord[]>([]);
  const [transactions, setTransactions] = useState<
    BlockchainTransactionRecord[]
  >([]);
  const [selectedRep, setSelectedRep] =
    useState<OnchainReputationRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadBlockchainDashboard = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoading(true);
    try {
      const [net, bcAgents, bcTxs] = await Promise.all([
        fetchBlockchainNetworkApi(),
        fetchOnchainAgentsApi(),
        fetchBlockchainTransactionsApi(),
      ]);
      setNetwork(net);
      setOnchainAgents(bcAgents);
      setTransactions(bcTxs);

      const taskRecords = await Promise.all(
        tasks.slice(0, 12).map((t) => fetchOnchainTaskApi(t.id))
      );
      setOnchainTasks(taskRecords);

      const firstReg = bcAgents.find((a) => a.registered_onchain);
      if (firstReg) {
        const rep = await fetchOnchainReputationApi(firstReg.db_agent_id);
        setSelectedRep(rep);
      } else {
        setSelectedRep(null);
      }
    } catch (err) {
      showToast(
        "Failed to load blockchain state",
        err instanceof Error ? err.message : "Network error",
        "error"
      );
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, tasks, showToast]);

  useEffect(() => {
    void loadBlockchainDashboard();
  }, [loadBlockchainDashboard]);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;
  if (loading && !network) {
    return <LoadingState label="Connecting to blockchain telemetry..." />;
  }

  const handleRegisterAgent = async (rec: OnchainAgentRecord) => {
    setBusyKey(`agent-${rec.db_agent_id}`);
    try {
      let txHash: string | undefined;
      if (account && network?.contracts.agent_identity) {
        txHash = await registerAgentWithMetaMask(
          network.contracts.agent_identity,
          rec.name,
          rec.role,
          []
        );
      }
      await registerAgentOnchainApi({
        agent_id: rec.db_agent_id,
        wallet_address: account ?? undefined,
        tx_hash: txHash,
      });
      showToast(
        `${rec.name} registered on-chain`,
        txHash ? `Tx: ${txHash.slice(0, 14)}...` : "Recorded on local node",
        "success"
      );
      await refreshWorkspace();
      await loadBlockchainDashboard();
    } catch (err) {
      showToast(
        "Agent registration failed",
        err instanceof Error ? err.message : "Transaction failed",
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleAnchorTask = async (taskRec: OnchainTaskRecord) => {
    setBusyKey(`task-${taskRec.db_task_id}`);
    try {
      let txHash: string | undefined;
      if (account && network?.contracts.task_registry) {
        txHash = await createTaskWithMetaMask(
          network.contracts.task_registry,
          `${taskRec.db_task_id}:${taskRec.title}`,
          taskRec.db_task_id
        );
      }
      await registerTaskOnchainApi({
        task_id: taskRec.db_task_id,
        tx_hash: txHash,
      });
      showToast(`Task #${taskRec.db_task_id} anchored on-chain`, undefined, "success");
      await refreshWorkspace();
      await loadBlockchainDashboard();
    } catch (err) {
      showToast(
        "Task registration failed",
        err instanceof Error ? err.message : "Transaction failed",
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleVerifyAndReward = async (taskRec: OnchainTaskRecord) => {
    setBusyKey(`verify-${taskRec.db_task_id}`);
    try {
      await verifyTaskOnchainApi(taskRec.db_task_id, {
        approved: true,
        score_delta: 5,
        reason: `Verified Task #${taskRec.db_task_id} outcome`,
      });
      showToast(
        `Task #${taskRec.db_task_id} verified on-chain`,
        "Reputation updated via AgentReputation.sol.",
        "success"
      );
      await refreshWorkspace();
      await loadBlockchainDashboard();
    } catch (err) {
      showToast(
        "Verification failed",
        err instanceof Error ? err.message : "Unable to verify on-chain",
        "error"
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleInspectReputation = async (dbAgentId: number) => {
    try {
      const rep = await fetchOnchainReputationApi(dbAgentId);
      setSelectedRep(rep);
    } catch (err) {
      showToast(
        "Unable to fetch reputation",
        err instanceof Error ? err.message : "Error",
        "error"
      );
    }
  };

  const txColumns: TableColumn<BlockchainTransactionRecord>[] = [
    {
      key: "event",
      header: "Transaction Type",
      render: (tx) => (
        <StatusBadge
          label={tx.event_type}
          tone={
            tx.event_type === "AgentRegistered"
              ? "blue"
              : tx.event_type === "TaskVerified" ||
                tx.event_type === "ReputationUpdated"
              ? "emerald"
              : "violet"
          }
        />
      ),
    },
    {
      key: "hash",
      header: "Transaction Hash",
      render: (tx) => (
        <span className="font-mono text-xs text-electric-400">
          {tx.transaction_hash ?? "No hash (failed before broadcast)"}
        </span>
      ),
    },
    {
      key: "block",
      header: "Block",
      render: (tx) => (
        <span className="font-mono text-xs text-slate-300">
          {tx.block_number ?? "—"}
        </span>
      ),
    },
    {
      key: "related",
      header: "Related Agent / Task",
      render: (tx) => (
        <span className="text-xs text-slate-300">
          {tx.related_agent_id ? `Agent #${tx.related_agent_id}` : ""}
          {tx.related_agent_id && tx.related_task_id ? " · " : ""}
          {tx.related_task_id ? `Task #${tx.related_task_id}` : ""}
          {!tx.related_agent_id && !tx.related_task_id ? "—" : ""}
        </span>
      ),
    },
    {
      key: "status",
      header: "Status",
      render: (tx) => (
        <StatusBadge
          label={tx.status}
          tone={tx.status === "confirmed" ? "emerald" : "rose"}
          dot
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Blockchain Dashboard &amp; Explorer
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Real Solidity smart contract state across AgentIdentity,
            TaskRegistry, and AgentReputation.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!account && (
            <button
              type="button"
              onClick={() => void connectWallet()}
              className="btn-secondary text-xs"
            >
              <Wallet className="h-3.5 w-3.5 text-violetglow-400" />
              Connect MetaMask
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadBlockchainDashboard()}
            className="btn-primary text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh On-Chain State
          </button>
        </div>
      </div>

      {/* Network Overview */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Blockchain Network"
          value={network?.connected ? network.network_name : "Offline"}
          subtext={
            network?.connected
              ? `Chain ID ${network.chain_id}`
              : network?.error ?? "Start Hardhat node"
          }
          icon={Link2}
          accent={network?.connected ? "emerald" : "amber"}
        />
        <StatCard
          label="Latest Block"
          value={network?.latest_block ?? "—"}
          subtext={
            network?.operator_configured
              ? "Operator signer active"
              : "MetaMask signing mode"
          }
          icon={Blocks}
          accent="blue"
        />
        <StatCard
          label="MetaMask Wallet"
          value={
            account ? `${account.slice(0, 6)}...${account.slice(-4)}` : "Disconnected"
          }
          subtext={
            account
              ? isSupportedNetwork
                ? walletNet
                : `Unsupported: ${walletNet}`
              : "Connect to sign transactions"
          }
          icon={Wallet}
          accent="violet"
        />
        <StatCard
          label="Verified Transactions"
          value={transactions.filter((t) => t.status === "confirmed").length}
          subtext={`${transactions.length} total recorded`}
          icon={CheckCircle2}
          accent="emerald"
        />
      </section>

      {/* Deployed Contract Addresses */}
      <section className="glass-card rounded-2xl p-5">
        <h2 className="mb-3 text-sm font-semibold text-white">
          Deployed Smart Contracts
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          {[
            { name: "AgentIdentity.sol", addr: network?.contracts.agent_identity },
            { name: "TaskRegistry.sol", addr: network?.contracts.task_registry },
            { name: "AgentReputation.sol", addr: network?.contracts.agent_reputation },
          ].map((c) => (
            <div
              key={c.name}
              className="rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-xs"
            >
              <p className="font-semibold text-electric-400">{c.name}</p>
              <p className="mt-1 truncate font-mono text-[11px] text-slate-300">
                {c.addr ?? "Not deployed"}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Agent Identity & On-Chain Reputation */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="glass-card rounded-2xl p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Cpu className="h-4 w-4 text-electric-400" />
            Agent On-Chain Identities ({onchainAgents.length})
          </h2>
          {onchainAgents.length === 0 ? (
            <p className="text-xs text-slate-400">
              Create an AI agent first to register its blockchain identity.
            </p>
          ) : (
            <div className="space-y-2.5">
              {onchainAgents.map((ag) => (
                <div
                  key={ag.db_agent_id}
                  className="rounded-xl border border-slate-800 bg-navy-950/60 p-3.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-white">
                        {ag.name}{" "}
                        <span className="text-electric-400">({ag.role})</span>
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                        {ag.registered_onchain
                          ? `On-Chain ID #${ag.blockchain_agent_id} · ${ag.wallet_address}`
                          : "Unregistered"}
                      </p>
                    </div>
                    {ag.registered_onchain ? (
                      <div className="flex items-center gap-2">
                        <StatusBadge label="Registered" tone="emerald" dot />
                        <button
                          type="button"
                          onClick={() =>
                            void handleInspectReputation(ag.db_agent_id)
                          }
                          className="btn-secondary py-1 text-[11px]"
                        >
                          View Reputation
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey === `agent-${ag.db_agent_id}`}
                        onClick={() => void handleRegisterAgent(ag)}
                        className="btn-primary py-1.5 text-[11px]"
                      >
                        {busyKey === `agent-${ag.db_agent_id}`
                          ? "Registering..."
                          : account
                          ? "Register (MetaMask)"
                          : "Register On-Chain"}
                      </button>
                    )}
                  </div>
                  {ag.registration_tx_hash && (
                    <p className="mt-1.5 truncate font-mono text-[10px] text-emerald-300/80">
                      Tx: {ag.registration_tx_hash}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="glass-card rounded-2xl p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
            <Award className="h-4 w-4 text-violetglow-400" />
            On-Chain Reputation Inspector
          </h2>
          {!selectedRep ? (
            <p className="text-xs text-slate-400">
              Register an agent on-chain and click &ldquo;View Reputation&rdquo;
              to inspect live AgentReputation.sol state.
            </p>
          ) : (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-navy-950/70 p-4">
                <div>
                  <p className="text-sm font-semibold text-white">
                    {selectedRep.agent_name}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {selectedRep.note}
                  </p>
                </div>
                <p className="font-mono text-2xl font-bold text-electric-400">
                  {selectedRep.onchain_score ?? "—"}
                </p>
              </div>

              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-2.5">
                  <p className="text-[10px] text-slate-400">Successful</p>
                  <p className="mt-1 font-mono text-sm font-bold text-emerald-400">
                    {selectedRep.successful_tasks}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-2.5">
                  <p className="text-[10px] text-slate-400">Verified</p>
                  <p className="mt-1 font-mono text-sm font-bold text-electric-400">
                    {selectedRep.verified_tasks}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-2.5">
                  <p className="text-[10px] text-slate-400">Failed</p>
                  <p className="mt-1 font-mono text-sm font-bold text-rose-400">
                    {selectedRep.failed_tasks}
                  </p>
                </div>
              </div>

              {selectedRep.history.length > 0 && (
                <div className="space-y-2">
                  <p className="font-medium text-slate-300">
                    On-Chain Reputation History
                  </p>
                  {selectedRep.history.map((h, i) => (
                    <div
                      key={i}
                      className="flex items-center justify-between rounded-lg border border-slate-800 bg-navy-950/50 px-3 py-2"
                    >
                      <span className="text-slate-300">
                        Task #{h.task_id}: {h.reason}
                      </span>
                      <span className="font-mono text-emerald-400">
                        {h.score_delta >= 0 ? `+${h.score_delta}` : h.score_delta}{" "}
                        (→ {h.new_score})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Task Records */}
      <section className="glass-card rounded-2xl p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldCheck className="h-4 w-4 text-emerald-400" />
          On-Chain Task Records &amp; Verification ({onchainTasks.length})
        </h2>
        {onchainTasks.length === 0 ? (
          <p className="text-xs text-slate-400">
            No tasks in your workspace yet. Create a task in Task Marketplace or
            run a Multi-Agent workflow.
          </p>
        ) : (
          <div className="space-y-2.5">
            {onchainTasks.map((t) => (
              <div
                key={t.db_task_id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-navy-950/60 p-3.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-electric-400">
                      DB Task #{t.db_task_id}
                    </span>
                    <span className="font-semibold text-white">{t.title}</span>
                    {t.onchain_verified ? (
                      <StatusBadge label="On-Chain Verified" tone="emerald" dot />
                    ) : t.blockchain_task_id ? (
                      <StatusBadge
                        label={`Chain #${t.blockchain_task_id} (${t.onchain_status ?? "Anchored"})`}
                        tone="blue"
                      />
                    ) : (
                      <StatusBadge label="Off-Chain Only" tone="slate" />
                    )}
                  </div>
                  {t.result_hash && (
                    <p className="mt-1 truncate font-mono text-[10px] text-slate-400">
                      Result Hash: {t.result_hash}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {!t.blockchain_task_id && (
                    <button
                      type="button"
                      disabled={busyKey === `task-${t.db_task_id}`}
                      onClick={() => void handleAnchorTask(t)}
                      className="btn-secondary py-1.5 text-[11px]"
                    >
                      {busyKey === `task-${t.db_task_id}`
                        ? "Anchoring..."
                        : "Anchor On-Chain"}
                    </button>
                  )}
                  {!t.onchain_verified && (
                    <button
                      type="button"
                      disabled={busyKey === `verify-${t.db_task_id}`}
                      onClick={() => void handleVerifyAndReward(t)}
                      className="btn-primary py-1.5 text-[11px]"
                    >
                      {busyKey === `verify-${t.db_task_id}`
                        ? "Verifying..."
                        : "Verify & Update Reputation"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Real Transaction Explorer */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white">
          Transaction Explorer ({transactions.length})
        </h2>
        {transactions.length === 0 ? (
          <EmptyState
            title="No on-chain transactions recorded yet"
            description="Register an AI agent or anchor/verify a task above to record real blockchain transaction receipts."
          />
        ) : (
          <DataTable
            data={transactions}
            columns={txColumns}
            keyExtractor={(tx) => String(tx.id)}
          />
        )}
      </section>
    </div>
  );
}
