import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  Bell,
  LogIn,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  User,
  Wallet,
} from "lucide-react";
import { useBlockMind } from "../../context/BlockMindContext";
import { useToast } from "../../context/ToastContext";
import { useWallet } from "../../context/WalletContext";
import { Modal } from "../ui/Modal";

interface NavbarProps {
  onOpenMobileMenu: () => void;
}

export function Navbar({ onOpenMobileMenu }: NavbarProps) {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const {
    globalSearch,
    setGlobalSearch,
    notifications,
    markAllNotificationsRead,
    currentUser,
    isAuthenticated,
    logout,
    refreshWorkspace,
    dataLoading,
  } = useBlockMind();
  const {
    hasMetaMask,
    account,
    chainId,
    networkName,
    isSupportedNetwork,
    connecting,
    connectWallet,
    disconnectWallet,
    switchNetwork,
  } = useWallet();

  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [walletModalOpen, setWalletModalOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(e.target as Node)
      ) {
        setNotifOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!globalSearch.trim()) return;
    navigate("/agents");
  };

  const handleWalletClick = async () => {
    if (account) {
      setWalletModalOpen(true);
      return;
    }
    if (!hasMetaMask) {
      setWalletModalOpen(true);
      return;
    }
    try {
      const addr = await connectWallet();
      if (addr) {
        showToast(
          "MetaMask connected",
          `${addr.slice(0, 6)}...${addr.slice(-4)}`,
          "success"
        );
      }
    } catch (err) {
      showToast(
        "Wallet connection failed",
        err instanceof Error ? err.message : "Rejected by user",
        "warning"
      );
    }
  };

  const handleSwitchChain = async (targetId: number) => {
    try {
      await switchNetwork(targetId);
      showToast("Network switched", undefined, "success");
    } catch (err) {
      showToast(
        "Network switch failed",
        err instanceof Error ? err.message : "Switch rejected",
        "error"
      );
    }
  };

  const shortAddr = account
    ? `${account.slice(0, 6)}...${account.slice(-4)}`
    : null;

  return (
    <>
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-obsidian/85 backdrop-blur-xl">
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex flex-1 items-center gap-3">
            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label="Open navigation menu"
              className="rounded-xl border border-slate-800 bg-navy-900/60 p-2 text-slate-300 hover:text-white lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <form
              onSubmit={handleSearchSubmit}
              className="relative hidden max-w-md flex-1 sm:block"
            >
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={globalSearch}
                onChange={(e) => setGlobalSearch(e.target.value)}
                placeholder="Search agents, roles, or capabilities..."
                className="input-field py-2 pl-10 text-xs"
              />
            </form>
          </div>

          <div ref={dropdownRef} className="flex items-center gap-2.5">
            {isAuthenticated && (
              <button
                type="button"
                onClick={() => void refreshWorkspace()}
                disabled={dataLoading}
                aria-label="Sync with backend"
                title="Refresh workspace from FastAPI backend"
                className="rounded-xl border border-slate-800 bg-navy-900/60 p-2 text-slate-300 transition hover:border-electric-400/40 hover:text-white disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-4 w-4 ${dataLoading ? "animate-spin" : ""}`}
                />
              </button>
            )}

            {/* MetaMask Wallet Button */}
            <button
              type="button"
              disabled={connecting}
              onClick={() => void handleWalletClick()}
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                account && !isSupportedNetwork
                  ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
                  : account
                  ? "border-emerald-400/35 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                  : "border-violetglow-400/30 bg-violetglow-500/10 text-violetglow-400 hover:bg-violetglow-500/20"
              }`}
            >
              {account && !isSupportedNetwork ? (
                <AlertTriangle className="h-3.5 w-3.5" />
              ) : (
                <Wallet className="h-3.5 w-3.5" />
              )}
              <span className="hidden md:inline">
                {connecting
                  ? "Connecting..."
                  : shortAddr
                  ? `${shortAddr} · ${networkName}`
                  : "Connect Wallet"}
              </span>
            </button>

            {/* Notifications Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setProfileOpen(false);
                }}
                aria-label="Notifications"
                className="relative rounded-xl border border-slate-800 bg-navy-900/60 p-2 text-slate-300 transition hover:border-electric-400/40 hover:text-white"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-electric-500 text-[10px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="glass-card absolute right-0 mt-2 w-80 rounded-2xl p-4 shadow-2xl">
                  <div className="mb-3 flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                      Notifications
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        markAllNotificationsRead();
                        showToast("Notifications cleared", undefined, "info");
                      }}
                      className="text-[11px] font-medium text-electric-400 hover:underline"
                    >
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-72 space-y-2.5 overflow-y-auto">
                    {notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`rounded-xl border p-2.5 text-xs ${
                          n.read
                            ? "border-slate-800 bg-navy-950/50 text-slate-400"
                            : "border-electric-400/30 bg-electric-500/10 text-slate-200"
                        }`}
                      >
                        <p className="font-medium">{n.title}</p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {n.description}
                        </p>
                        <p className="mt-1 text-[10px] text-slate-500">
                          {n.timestamp}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* User Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((prev) => !prev);
                  setNotifOpen(false);
                }}
                className="flex items-center gap-2 rounded-xl border border-slate-800 bg-navy-900/60 px-2.5 py-1.5 text-xs text-slate-200 transition hover:border-electric-400/40"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-electric-500/20 text-electric-400">
                  <User className="h-3.5 w-3.5" />
                </div>
                <span className="hidden max-w-[120px] truncate font-medium sm:inline">
                  {currentUser ? currentUser.username : "Sign In"}
                </span>
              </button>

              {profileOpen && (
                <div className="glass-card absolute right-0 mt-2 w-64 rounded-2xl p-3.5 shadow-2xl">
                  <div className="border-b border-slate-800 pb-3">
                    <p className="text-sm font-semibold text-white">
                      {currentUser ? currentUser.username : "Not Authenticated"}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      {currentUser
                        ? currentUser.email
                        : "Sign in to access your persistent workspace"}
                    </p>
                    <span className="mt-1.5 inline-block rounded bg-white/5 px-2 py-0.5 text-[10px] text-emerald-400">
                      {isAuthenticated ? "JWT Session Active" : "Guest"}
                    </span>
                  </div>

                  <div className="mt-2.5 space-y-1">
                    {!isAuthenticated ? (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          navigate("/auth");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-slate-200 hover:bg-white/5"
                      >
                        <LogIn className="h-3.5 w-3.5 text-electric-400" />
                        Sign In / Register
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          logout();
                          setProfileOpen(false);
                          showToast("Signed out", undefined, "info");
                          navigate("/auth");
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs text-rose-300 hover:bg-white/5"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        Sign Out
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <Modal
        open={walletModalOpen}
        onClose={() => setWalletModalOpen(false)}
        title="MetaMask Wallet & Network"
        subtitle="Non-custodial Ethers.js v6 connection (private keys are never requested or stored)"
      >
        <div className="space-y-4 text-xs text-slate-300">
          {!hasMetaMask ? (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-4 text-amber-200">
              MetaMask browser extension was not detected. Install MetaMask to
              sign transactions directly, or use backend operator signing on the
              Blockchain Dashboard when configured in{" "}
              <code className="font-mono">.env</code>.
            </div>
          ) : !account ? (
            <div className="space-y-3">
              <p>Connect MetaMask to sign on-chain identity and task transactions.</p>
              <button
                type="button"
                onClick={() => void handleWalletClick()}
                className="btn-primary text-xs"
              >
                <Wallet className="h-3.5 w-3.5" />
                Connect MetaMask
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-2 rounded-xl border border-slate-800 bg-navy-950/80 p-4 font-mono">
                <p>
                  Address: <span className="text-electric-400">{account}</span>
                </p>
                <p>
                  Network:{" "}
                  <span
                    className={
                      isSupportedNetwork ? "text-emerald-400" : "text-amber-300"
                    }
                  >
                    {networkName} (Chain ID: {chainId})
                  </span>
                </p>
              </div>

              {!isSupportedNetwork && (
                <p className="text-amber-300">
                  Unsupported network detected. Switch to Hardhat Local (31337)
                  or Sepolia Testnet (11155111):
                </p>
              )}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleSwitchChain(31337)}
                  className="btn-secondary py-2 text-xs"
                >
                  Switch to Hardhat Local (31337)
                </button>
                <button
                  type="button"
                  onClick={() => void handleSwitchChain(11155111)}
                  className="btn-secondary py-2 text-xs"
                >
                  Switch to Sepolia (11155111)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    disconnectWallet();
                    setWalletModalOpen(false);
                  }}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300 hover:bg-rose-500/20"
                >
                  Disconnect
                </button>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
