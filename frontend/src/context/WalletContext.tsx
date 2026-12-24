import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { BrowserProvider, Contract, keccak256, toUtf8Bytes } from "ethers";
import AgentIdentityArtifact from "../blockchain/abis/AgentIdentity.json";
import TaskRegistryArtifact from "../blockchain/abis/TaskRegistry.json";

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
  on?: (event: string, handler: (...args: unknown[]) => void) => void;
  removeListener?: (event: string, handler: (...args: unknown[]) => void) => void;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
  }
}

export const SUPPORTED_CHAINS: Record<
  number,
  { name: string; hexId: string; rpcUrl: string }
> = {
  31337: {
    name: "Hardhat Local",
    hexId: "0x7a69",
    rpcUrl: import.meta.env.VITE_RPC_URL ?? "http://127.0.0.1:8545",
  },
  11155111: {
    name: "Sepolia Testnet",
    hexId: "0xaa36a7",
    rpcUrl: "https://rpc.sepolia.org",
  },
};

interface WalletContextValue {
  hasMetaMask: boolean;
  account: string | null;
  chainId: number | null;
  networkName: string;
  isSupportedNetwork: boolean;
  connecting: boolean;
  walletError: string | null;
  connectWallet: () => Promise<string | null>;
  disconnectWallet: () => void;
  switchNetwork: (targetChainId: number) => Promise<void>;
  registerAgentWithMetaMask: (
    contractAddress: string,
    name: string,
    role: string,
    capabilities: string[]
  ) => Promise<string>;
  createTaskWithMetaMask: (
    contractAddress: string,
    specText: string,
    externalTaskId: number
  ) => Promise<string>;
}

const WalletContext = createContext<WalletContextValue | undefined>(undefined);

function getNetworkLabel(chainId: number | null): string {
  if (chainId === null) return "Not Connected";
  return SUPPORTED_CHAINS[chainId]?.name ?? `Unsupported Chain (${chainId})`;
}

export function WalletProvider({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<string | null>(null);
  const [chainId, setChainId] = useState<number | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [walletError, setWalletError] = useState<string | null>(null);

  const hasMetaMask = typeof window !== "undefined" && Boolean(window.ethereum);

  const syncExistingConnection = useCallback(async () => {
    if (!window.ethereum) return;
    try {
      const accounts = (await window.ethereum.request({
        method: "eth_accounts",
      })) as string[];
      if (accounts && accounts.length > 0) {
        setAccount(accounts[0]);
        const hexChain = (await window.ethereum.request({
          method: "eth_chainId",
        })) as string;
        setChainId(parseInt(hexChain, 16));
      }
    } catch {
      // Ignore silent check errors
    }
  }, []);

  useEffect(() => {
    void syncExistingConnection();
    const eth = window.ethereum;
    if (!eth?.on) return;

    const handleAccountsChanged = (accountsRaw: unknown) => {
      const list = Array.isArray(accountsRaw) ? (accountsRaw as string[]) : [];
      setAccount(list[0] ?? null);
      if (list.length === 0) setChainId(null);
    };

    const handleChainChanged = (hexRaw: unknown) => {
      if (typeof hexRaw === "string") {
        setChainId(parseInt(hexRaw, 16));
      }
    };

    eth.on("accountsChanged", handleAccountsChanged);
    eth.on("chainChanged", handleChainChanged);
    return () => {
      eth.removeListener?.("accountsChanged", handleAccountsChanged);
      eth.removeListener?.("chainChanged", handleChainChanged);
    };
  }, [syncExistingConnection]);

  const connectWallet = useCallback(async (): Promise<string | null> => {
    if (!window.ethereum) {
      const msg =
        "MetaMask extension was not detected. Install MetaMask or use backend operator signing on Hardhat Local.";
      setWalletError(msg);
      throw new Error(msg);
    }
    setConnecting(true);
    setWalletError(null);
    try {
      const accounts = (await window.ethereum.request({
        method: "eth_requestAccounts",
      })) as string[];
      const hexChain = (await window.ethereum.request({
        method: "eth_chainId",
      })) as string;
      const connected = accounts[0] ?? null;
      setAccount(connected);
      setChainId(parseInt(hexChain, 16));
      return connected;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Wallet connection rejected";
      setWalletError(msg);
      throw new Error(msg);
    } finally {
      setConnecting(false);
    }
  }, []);

  const disconnectWallet = useCallback(() => {
    setAccount(null);
    setChainId(null);
    setWalletError(null);
  }, []);

  const switchNetwork = useCallback(async (targetChainId: number) => {
    if (!window.ethereum) {
      throw new Error("MetaMask extension is not available");
    }
    const target = SUPPORTED_CHAINS[targetChainId];
    if (!target) {
      throw new Error(`Unsupported target chain ${targetChainId}`);
    }
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: target.hexId }],
      });
      setChainId(targetChainId);
    } catch (err: unknown) {
      const code = (err as { code?: number })?.code;
      if (code === 4902) {
        await window.ethereum.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: target.hexId,
              chainName: target.name,
              rpcUrls: [target.rpcUrl],
              nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
            },
          ],
        });
        setChainId(targetChainId);
      } else {
        throw err;
      }
    }
  }, []);

  const registerAgentWithMetaMask = useCallback(
    async (
      contractAddress: string,
      name: string,
      role: string,
      capabilities: string[]
    ): Promise<string> => {
      if (!window.ethereum) {
        throw new Error("MetaMask is not installed");
      }
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const signerAddr = await signer.getAddress();
      const contract = new Contract(
        contractAddress,
        AgentIdentityArtifact.abi,
        signer
      );
      const capHash = keccak256(toUtf8Bytes(capabilities.join(",")));
      const tx = await contract.registerAgent(signerAddr, name, role, capHash);
      const receipt = await tx.wait();
      return (receipt?.hash ?? tx.hash) as string;
    },
    []
  );

  const createTaskWithMetaMask = useCallback(
    async (
      contractAddress: string,
      specText: string,
      externalTaskId: number
    ): Promise<string> => {
      if (!window.ethereum) {
        throw new Error("MetaMask is not installed");
      }
      const provider = new BrowserProvider(window.ethereum);
      const signer = await provider.getSigner();
      const contract = new Contract(
        contractAddress,
        TaskRegistryArtifact.abi,
        signer
      );
      const specHash = keccak256(toUtf8Bytes(specText));
      const tx = await contract.createTask(specHash, externalTaskId);
      const receipt = await tx.wait();
      return (receipt?.hash ?? tx.hash) as string;
    },
    []
  );

  return (
    <WalletContext.Provider
      value={{
        hasMetaMask,
        account,
        chainId,
        networkName: getNetworkLabel(chainId),
        isSupportedNetwork:
          chainId !== null && Boolean(SUPPORTED_CHAINS[chainId]),
        connecting,
        walletError,
        connectWallet,
        disconnectWallet,
        switchNetwork,
        registerAgentWithMetaMask,
        createTaskWithMetaMask,
      }}
    >
      {children}
    </WalletContext.Provider>
  );
}

export function useWallet(): WalletContextValue {
  const ctx = useContext(WalletContext);
  if (!ctx) {
    throw new Error("useWallet must be used within a WalletProvider");
  }
  return ctx;
}
