import { BaseError, ContractFunctionRevertedError, createPublicClient, formatEther, formatUnits, http, parseAbi, type Address, type Hex } from "viem";
import { bscTestnet } from "viem/chains";
import { saleAbi } from "./saleAbi";

export const RPC = "https://bsc-testnet-rpc.publicnode.com";
export const EXPLORER = "https://testnet.bscscan.com";
export const PORTAL: Address = "0x000042108465206185A077Edc3F3fd2b49060000";
export const CUSDC: Address = "0xbD875FBC6048461f703691793049Da082CeF9e78";
export const USDC: Address = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
export const ZERO_HANDLE = `0x${"0".repeat(64)}`;

export const chain = { ...bscTestnet, rpcUrls: { default: { http: [RPC] } } };
export const publicClient = createPublicClient({ chain, transport: http(RPC, { batch: true }) });

const portalAbi = parseAbi([
  "function launchQuoteConfig(uint8 kind, address quote) view returns (bool enabled, uint256 quotePriceUsd)",
  "function featureFlags() view returns (uint256)",
]);
export const usdcAbi = parseAbi(["function mint(address to, uint256 amount)"]);

export const STAGES = ["Open", "Closed", "Revealed", "Launched", "Failed"] as const;
export type Stage = (typeof STAGES)[number];

export type SaleSettings = {
  cap: bigint;
  minRaise: bigint;
  minBidders: number;
  /** Most one wallet can bid in total. 0 = no limit. */
  maxBid: bigint;
  saleSupply: bigint;
  poolSupply: bigint;
  reserve: bigint;
};

/** Settings in contracts/script/Deploy.s.sol, shown only until a sale is deployed. */
export const PLANNED: SaleSettings = {
  cap: 200_000_000n,
  minRaise: 100_000_000n,
  minBidders: 2,
  maxBid: 100_000_000n,
  saleSupply: 200_000n * 10n ** 18n,
  poolSupply: 800_000n * 10n ** 18n,
  reserve: 1_600_000_000_000_000_000n,
};

export type SaleState = SaleSettings & {
  stage: Stage;
  endTime: number;
  bidders: number;
  totalDemand: bigint;
  token: Address;
  pool: Address;
};

export type PortalState = { block: bigint; enabled: boolean; priceUsd: bigint; creationPaused: boolean };

export async function readPortal(): Promise<PortalState> {
  const [block, [enabled, priceUsd], flags] = await Promise.all([
    publicClient.getBlockNumber(),
    publicClient.readContract({ address: PORTAL, abi: portalAbi, functionName: "launchQuoteConfig", args: [0, "0x0000000000000000000000000000000000000000"] }),
    publicClient.readContract({ address: PORTAL, abi: portalAbi, functionName: "featureFlags" }),
  ]);
  return { block, enabled, priceUsd, creationPaused: (flags & 1n) === 1n };
}

export async function readSale(address: Address): Promise<SaleState> {
  const c = { address, abi: saleAbi } as const;
  const [cap, minRaise, minBidders, maxBid, saleSupply, poolSupply, reserve, stage, endTime, bidders, totalDemand, token, pool] = await Promise.all([
    publicClient.readContract({ ...c, functionName: "cap" }),
    publicClient.readContract({ ...c, functionName: "minRaise" }),
    publicClient.readContract({ ...c, functionName: "minBidders" }),
    publicClient.readContract({ ...c, functionName: "maxBidPerWallet" }).catch((e) => {
      // The Batch 1 sale was deployed before this setting existed, so it has no limit.
      if (e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError)) return 0n;
      throw e;
    }),
    publicClient.readContract({ ...c, functionName: "saleSupply" }),
    publicClient.readContract({ ...c, functionName: "poolSupply" }),
    publicClient.readContract({ ...c, functionName: "liquidityReserve" }),
    publicClient.readContract({ ...c, functionName: "stage" }),
    publicClient.readContract({ ...c, functionName: "endTime" }),
    publicClient.readContract({ ...c, functionName: "bidderCount" }),
    publicClient.readContract({ ...c, functionName: "totalDemand" }),
    publicClient.readContract({ ...c, functionName: "token" }),
    publicClient.readContract({ ...c, functionName: "pool" }),
  ]);
  return { cap, minRaise, minBidders, maxBid, saleSupply, poolSupply, reserve, stage: STAGES[stage], endTime: Number(endTime), bidders, totalDemand, token, pool };
}

export type BuyerState = { bidHandle: Hex; requested: boolean; claimed: boolean; refunded: boolean };

export async function readBuyer(sale: Address, buyer: Address): Promise<BuyerState> {
  const c = { address: sale, abi: saleAbi, args: [buyer] } as const;
  const [bidHandle, requested, claimed, refunded] = await Promise.all([
    publicClient.readContract({ ...c, functionName: "bidHandle" }),
    publicClient.readContract({ ...c, functionName: "claimRequested" }),
    publicClient.readContract({ ...c, functionName: "claimed" }),
    publicClient.readContract({ ...c, functionName: "refunded" }),
  ]);
  return { bidHandle, requested, claimed, refunded };
}

/**
 * cUSDC to load before a bid. Wrapping is public, so loading the exact bid would give it away. Everyone loads the
 * same amount instead: the wallet limit, or the sale cap when there is no limit (in whole multiples for bigger bids).
 */
export function loadAmount(s: SaleSettings, bid: bigint) {
  const unit = s.maxBid || s.cap;
  return ((bid + unit - 1n) / unit) * unit;
}

/** Flap's published creation floor, in 18-decimal USD: $750 x total supply / tokens in the pool. */
export const floorUsd = (s: SaleSettings) => (750n * 10n ** 18n * (s.saleSupply + s.poolSupply)) / s.poolSupply;
export const reserveUsd = (s: SaleSettings, priceUsd: bigint) => (s.reserve * priceUsd) / 10n ** 18n;

const num = (n: string, digits = 2) => Number(n).toLocaleString("en-US", { maximumFractionDigits: digits });
export const fmtUsdc = (v: bigint) => `${num(formatUnits(v, 6))} cUSDC`;
export const fmtTokens = (v: bigint) => num(formatEther(v), 0);
export const fmtBnb = (v: bigint) => `${num(formatEther(v), 4)} tBNB`;
export const fmtUsd = (v: bigint) => Number(formatEther(v)).toLocaleString("en-US", { style: "currency", currency: "USD" });
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-6)}`;
