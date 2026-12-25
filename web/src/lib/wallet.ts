import { BaseError, ContractFunctionRevertedError, createWalletClient, custom, http, UserRejectedRequestError, type Address, type EIP1193Provider, type Hex, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { chain, LOCAL_RPC, publicClient } from "./chain";

export type Wallet = { client: WalletClient; address: Address };

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export class PlainError extends Error {}

export async function connectWallet(): Promise<Wallet> {
  if (LOCAL_RPC) {
    // A throwaway key made by ops/local.mjs, so trying the site on a local chain needs no wallet app.
    const account = privateKeyToAccount(process.env.NEXT_PUBLIC_LOCAL_KEY as Hex);
    return { client: createWalletClient({ account, chain, transport: http(LOCAL_RPC) }), address: account.address };
  }
  if (!window.ethereum) throw new PlainError("No browser wallet found. Install MetaMask or another BSC wallet, then reload this page.");
  const client = createWalletClient({ chain, transport: custom(window.ethereum) });
  const [address] = await client.requestAddresses();
  if ((await client.getChainId()) !== chain.id) {
    try {
      await client.switchChain({ id: chain.id });
    } catch (e) {
      if (e instanceof BaseError && e.walk((x) => x instanceof UserRejectedRequestError)) throw e;
      await client.addChain({ chain });
    }
  }
  return { client: createWalletClient({ account: address, chain, transport: custom(window.ethereum) }), address };
}

type Call = Parameters<typeof publicClient.simulateContract>[0];

/** Simulate first, so a call that would revert costs no gas, then send and wait for the receipt. */
export async function send(wallet: Wallet, call: Omit<Call, "account" | "chain">) {
  const { request } = await publicClient.simulateContract({ ...call, account: wallet.address } as Call);
  const hash = await wallet.client.writeContract({ ...request, account: wallet.client.account, chain } as Parameters<WalletClient["writeContract"]>[0]);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new PlainError(`The transaction was included but failed on-chain: ${hash}`);
  return hash;
}

const REVERTS: Record<string, string> = {
  SaleEnded: "Bidding has ended for this sale.",
  SaleNotEnded: "Bidding is still open. The total can be revealed after the end time.",
  WrongStage: "The sale has already moved to another step. The page will refresh shortly.",
  NoBid: "This wallet has no bid in this sale.",
  AlreadyClaimed: "This wallet has already claimed its tokens.",
  AlreadyRefunded: "This wallet has already been refunded.",
  KMSInvalidSigner: "The decryption proof was not signed by the Zama KMS, so the contract rejected it.",
};

export function explain(e: unknown): string {
  if (e instanceof PlainError) return e.message;
  // The Zama SDK wraps wallet and chain errors; explain the original one.
  if (e instanceof Error && !(e instanceof BaseError)) {
    let cause = e.cause;
    while (cause instanceof Error && !(cause instanceof BaseError)) cause = cause.cause;
    if (cause instanceof BaseError) return explain(cause);
  }
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return "You cancelled the request in your wallet. Nothing was sent.";
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const name = revert.data?.errorName ?? "";
      return REVERTS[name] ?? `The contract rejected this call: ${name || revert.signature || revert.shortMessage}`;
    }
    if (/insufficient funds|exceeds the balance/i.test(e.message)) return "This wallet needs a little tBNB for gas. The BNB Chain testnet faucet gives it out.";
    return e.shortMessage;
  }
  return e instanceof Error ? e.message : String(e);
}
