import { BaseError, ContractFunctionRevertedError, createPublicClient, formatEther, formatUnits, http, parseAbi, zeroAddress, type Address, type Hex } from "viem";
import { bscTestnet } from "viem/chains";
import { saleAbi } from "./saleAbi";

/** Set only by ops/local.mjs, which runs this site against a copy of the testnet on the same computer. */
export const LOCAL_RPC = process.env.NODE_ENV === "development" ? process.env.NEXT_PUBLIC_LOCAL_RPC : undefined;
export const RPC = LOCAL_RPC ?? "https://bsc-testnet-rpc.publicnode.com";
export const EXPLORER = "https://testnet.bscscan.com";
export const PORTAL: Address = "0x000042108465206185A077Edc3F3fd2b49060000";
export const CUSDC: Address = "0xbD875FBC6048461f703691793049Da082CeF9e78";
export const USDC: Address = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
/** Flap's test dollar: 18 decimals, open mint, accepted by the Portal as a pool currency. */
export const FLAP_USD: Address = "0x190C989D5665a0e404B444b53CAE9AbCfb600157";
export const ZERO_HANDLE = `0x${"0".repeat(64)}`;

export const chain = { ...bscTestnet, rpcUrls: { default: { http: [RPC] } } };
export const publicClient = createPublicClient({ chain, transport: http(RPC, { batch: true }) });

const portalAbi = parseAbi([
  "function launchQuoteConfig(uint8 kind, address quote) view returns (bool enabled, uint256 quotePriceUsd)",
  "function featureFlags() view returns (uint256)",
]);
export const usdcAbi = parseAbi(["function mint(address to, uint256 amount)"]);
const balanceAbi = parseAbi([
  "function balanceOf(address) view returns (uint256)",
  "function confidentialBalanceOf(address) view returns (bytes32)",
]);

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
  /** Pool currency. The zero address means native tBNB. */
  quote: Address;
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
  quote: FLAP_USD,
  reserve: 1_000n * 10n ** 18n,
};

export type SaleState = SaleSettings & {
  stage: Stage;
  endTime: number;
  bidders: number;
  totalDemand: bigint;
  token: Address;
  /** Private form of the token, which claims are paid in. */
  confidentialToken: Address;
  pool: Address;
};

export type PortalState = { block: bigint; enabled: boolean; priceUsd: bigint; creationPaused: boolean };

/** Portal state, with its price for the given pool currency. */
export async function readPortal(quote: Address): Promise<PortalState> {
  const [block, [enabled, priceUsd], flags] = await Promise.all([
    publicClient.getBlockNumber(),
    publicClient.readContract({ address: PORTAL, abi: portalAbi, functionName: "launchQuoteConfig", args: [0, quote] }),
    publicClient.readContract({ address: PORTAL, abi: portalAbi, functionName: "featureFlags" }),
  ]);
  return { block, enabled, priceUsd, creationPaused: (flags & 1n) === 1n };
}

/** Settings added after earlier sales: Batch 1 had no wallet limit and a native tBNB pool, Batch 2 no private claims. */
const orBefore = <T>(read: Promise<T>, before: T) =>
  read.catch((e) => {
    if (e instanceof BaseError && e.walk((x) => x instanceof ContractFunctionRevertedError)) return before;
    throw e;
  });

export async function readSale(address: Address): Promise<SaleState> {
  const c = { address, abi: saleAbi } as const;
  const [cap, minRaise, minBidders, maxBid, quote, saleSupply, poolSupply, reserve, stage, endTime, bidders, totalDemand, token, confidentialToken, pool] = await Promise.all([
    publicClient.readContract({ ...c, functionName: "cap" }),
    publicClient.readContract({ ...c, functionName: "minRaise" }),
    publicClient.readContract({ ...c, functionName: "minBidders" }),
    orBefore(publicClient.readContract({ ...c, functionName: "maxBidPerWallet" }), 0n),
    orBefore(publicClient.readContract({ ...c, functionName: "quoteToken" }), zeroAddress),
    publicClient.readContract({ ...c, functionName: "saleSupply" }),
    publicClient.readContract({ ...c, functionName: "poolSupply" }),
    publicClient.readContract({ ...c, functionName: "liquidityReserve" }),
    publicClient.readContract({ ...c, functionName: "stage" }),
    publicClient.readContract({ ...c, functionName: "endTime" }),
    publicClient.readContract({ ...c, functionName: "bidderCount" }),
    publicClient.readContract({ ...c, functionName: "totalDemand" }),
    publicClient.readContract({ ...c, functionName: "token" }),
    orBefore(publicClient.readContract({ ...c, functionName: "confidentialToken" }), zeroAddress),
    publicClient.readContract({ ...c, functionName: "pool" }),
  ]);
  return { cap, minRaise, minBidders, maxBid, quote, saleSupply, poolSupply, reserve, stage: STAGES[stage], endTime: Number(endTime), bidders, totalDemand, token, confidentialToken, pool };
}

export type BuyerState = {
  bidHandle: Hex;
  claimed: boolean;
  refunded: boolean;
  /** Encrypted balance of private tokens. Changes with every claim, transfer and conversion. */
  tokensHandle: Hex;
  publicTokens: bigint;
};

export async function readBuyer(sale: Address, { token, confidentialToken }: SaleState, buyer: Address): Promise<BuyerState> {
  const c = { address: sale, abi: saleAbi, args: [buyer] } as const;
  const [bidHandle, claimed, refunded, tokensHandle, publicTokens] = await Promise.all([
    publicClient.readContract({ ...c, functionName: "bidHandle" }),
    publicClient.readContract({ ...c, functionName: "claimed" }),
    publicClient.readContract({ ...c, functionName: "refunded" }),
    confidentialToken === zeroAddress ? (ZERO_HANDLE as Hex) : publicClient.readContract({ address: confidentialToken, abi: balanceAbi, functionName: "confidentialBalanceOf", args: [buyer] }),
    token === zeroAddress ? 0n : publicClient.readContract({ address: token, abi: balanceAbi, functionName: "balanceOf", args: [buyer] }),
  ]);
  return { bidHandle, claimed, refunded, tokensHandle, publicTokens };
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
/** Private tokens have 6 decimals. */
export const fmtPrivate = (v: bigint) => num(formatUnits(v, 6), 6);
export const quoteName = (quote: Address) => (quote === zeroAddress ? "tBNB" : quote === FLAP_USD ? "Flap test USD" : short(quote));
export const fmtQuote = (v: bigint, quote: Address) => `${num(formatEther(v), 4)} ${quoteName(quote)}`;
export const fmtUsd = (v: bigint) => Number(formatEther(v)).toLocaleString("en-US", { style: "currency", currency: "USD" });
export const short = (s: string) => `${s.slice(0, 8)}…${s.slice(-6)}`;
