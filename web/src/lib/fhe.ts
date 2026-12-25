import { createWalletClient, http, type Address, type Hex, type WalletClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { chain, CUSDC, LOCAL_RPC, publicClient, RPC } from "./chain";

// The SDK is loaded on first use, so the page renders without it. Encryption runs in this browser:
// the plain amount is never sent to the relayer, to our host or to the chain.
async function createSdk(walletClient: WalletClient) {
  const [{ ZamaSDK, MemoryStorage, indexedDBStorage, cleartext }, { createConfig }, { web }, { bscTestnet }] = await Promise.all([
    import("@zama-fhe/sdk"),
    import("@zama-fhe/sdk/viem"),
    import("@zama-fhe/sdk/web"),
    import("@zama-fhe/sdk/chains"),
  ]);
  return new ZamaSDK(
    createConfig({
      // The executor address is only read by the local stand-in for Zama's network.
      chains: [{ ...bscTestnet, network: RPC, ...(LOCAL_RPC && { executorAddress: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08" as const }) }],
      publicClient,
      walletClient,
      // Kept in this browser, so a conversion that was interrupted halfway can be finished after a reload.
      storage: indexedDBStorage,
      permitStorage: new MemoryStorage(),
      relayers: { [bscTestnet.id]: LOCAL_RPC ? cleartext() : web() },
    }),
  );
}

/** A throwaway signer for operations that need no wallet. It is never funded or stored. */
const throwaway = () => createWalletClient({ account: privateKeyToAccount(generatePrivateKey()), chain, transport: http(RPC) });

// One SDK at a time, because each one owns an encryption worker.
let active: { client: WalletClient; sdk: ReturnType<typeof createSdk> } | undefined;

/** The SDK for this wallet. Without a wallet, whichever SDK is active, or a new one with a throwaway signer. */
function sdkFor(client?: WalletClient) {
  if (active && (!client || active.client === client)) return active.sdk;
  releaseSdk();
  const entry = { client: client ?? throwaway(), sdk: undefined as unknown as ReturnType<typeof createSdk> };
  entry.sdk = createSdk(entry.client).catch((e) => {
    if (active === entry) active = undefined; // a failed load can be tried again
    throw e;
  });
  active = entry;
  return entry.sdk;
}

/** Stop the active SDK and its worker; with a client, only if it belongs to that wallet. Work in flight still finishes. */
export function releaseSdk(client?: WalletClient) {
  if (!active || (client && active.client !== client)) return;
  active.sdk.then((sdk) => sdk.terminate(), () => {});
  active = undefined;
}

/** Zama's helper for a confidential token: shield (approve, then wrap), operator approval and unshield. */
export const wrappedFor = async (wallet: WalletClient, token: Address = CUSDC) => (await sdkFor(wallet)).createWrappedToken(token);

export type EncryptedBid = { handle: Hex; proof: Hex };

async function encrypt(client: WalletClient | undefined, amount: bigint, contractAddress: Address, userAddress: Address): Promise<EncryptedBid> {
  const sdk = await sdkFor(client);
  const r = await sdk.encrypt({ values: [{ type: "euint64", value: amount }], contractAddress, userAddress });
  return { handle: r.encryptedValues[0] as Hex, proof: r.inputProof };
}

export const encryptBid = (wallet: WalletClient, user: Address, sale: Address, amount: bigint) => encrypt(wallet, amount, sale, user);

/** Real encryption and relayer proof, bound to a throwaway address, so it needs no wallet and cannot be spent. */
export function encryptTestBid(amount: bigint, contractAddress: Address): Promise<EncryptedBid> {
  return encrypt(undefined, amount, contractAddress, throwaway().account.address);
}

const NOT_READY = ["not_ready_for_decryption", "not_allowed_on_host_acl", "readiness_check_timed_out", "response_timed_out"];

/**
 * "Proof not ready yet": the relayer or RPC has not caught up with the transaction that made the value public.
 * SDK 3.9.2 reports this as a DecryptionFailedError that isRetryable() calls permanent; the reason is in its cause.
 */
function notReadyYet(e: unknown): boolean {
  for (let x = e; x instanceof Error; x = x.cause) {
    const label = (x as { relayerApiError?: { label?: string } }).relayerApiError?.label;
    if (x.name === "AclPublicDecryptionError" || (label && NOT_READY.includes(label))) return true;
  }
  return false;
}

/** Fetch a value marked for public decryption, with the KMS proof. Waits while the proof is not ready; permanent errors fail at once. */
export async function fetchKmsProof(handle: Hex): Promise<{ value: bigint; encoded: Hex; proof: Hex }> {
  const [sdk, { isRetryable, retryAfterSeconds }] = await Promise.all([sdkFor(), import("@zama-fhe/sdk")]);
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await sdk.decryption.decryptPublicValues([handle]);
      return { value: BigInt(r.abiEncodedClearValues), encoded: r.abiEncodedClearValues, proof: r.decryptionProof };
    } catch (e) {
      if (attempt >= 4 || !(isRetryable(e) || notReadyYet(e))) throw e;
      await new Promise((r) => setTimeout(r, (retryAfterSeconds(e) ?? 4) * 1000));
    }
  }
}

/** The owner signs a permit; the relayer then re-encrypts the value so only this browser can read it. */
export async function decryptOwn(wallet: WalletClient, contractAddress: Address, handle: Hex): Promise<bigint> {
  const sdk = await sdkFor(wallet);
  const values = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
  return BigInt(values[handle] as bigint);
}
