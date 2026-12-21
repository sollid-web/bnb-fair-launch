import { createWalletClient, http, type Address, type Hex, type WalletClient } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { chain, publicClient, RPC } from "./chain";

// The SDK is loaded on first use, so the page renders without it. Encryption runs in this browser:
// the plain amount is never sent to the relayer, to our host or to the chain.
async function sdkFor(walletClient: WalletClient) {
  const [{ ZamaSDK, MemoryStorage }, { createConfig }, { web }, { bscTestnet }] = await Promise.all([
    import("@zama-fhe/sdk"),
    import("@zama-fhe/sdk/viem"),
    import("@zama-fhe/sdk/web"),
    import("@zama-fhe/sdk/chains"),
  ]);
  return new ZamaSDK(
    createConfig({
      chains: [{ ...bscTestnet, network: RPC }],
      publicClient,
      walletClient,
      storage: new MemoryStorage(),
      relayers: { [bscTestnet.id]: web() },
    }),
  );
}

/** A throwaway signer for operations that need no wallet. It is never funded or stored. */
const throwaway = () => createWalletClient({ account: privateKeyToAccount(generatePrivateKey()), chain, transport: http(RPC) });

export type EncryptedBid = { handle: Hex; proof: Hex };

async function encrypt(client: WalletClient, amount: bigint, contractAddress: Address, userAddress: Address): Promise<EncryptedBid> {
  const sdk = await sdkFor(client);
  const r = await sdk.encrypt({ values: [{ type: "euint64", value: amount }], contractAddress, userAddress });
  return { handle: r.encryptedValues[0] as Hex, proof: r.inputProof };
}

export const encryptBid = (wallet: WalletClient, user: Address, sale: Address, amount: bigint) => encrypt(wallet, amount, sale, user);

/** Real encryption and relayer proof, bound to a throwaway address, so it needs no wallet and cannot be spent. */
export function encryptTestBid(amount: bigint, contractAddress: Address): Promise<EncryptedBid> {
  const client = throwaway();
  return encrypt(client, amount, contractAddress, client.account.address);
}

/** Fetch a value marked for public decryption, with the KMS proof. Retries while the relayer catches up with the chain. */
export async function fetchKmsProof(handle: Hex): Promise<{ value: bigint; encoded: Hex; proof: Hex }> {
  const sdk = await sdkFor(throwaway());
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await sdk.decryption.decryptPublicValues([handle]);
      return { value: BigInt(r.abiEncodedClearValues), encoded: r.abiEncodedClearValues, proof: r.decryptionProof };
    } catch (e) {
      if (attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 4000));
    }
  }
}

/** The bidder signs a permit; the relayer then re-encrypts the bid so only this browser can read it. */
export async function decryptOwnBid(wallet: WalletClient, sale: Address, handle: Hex): Promise<bigint> {
  const sdk = await sdkFor(wallet);
  const values = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: sale }]);
  return BigInt(values[handle] as bigint);
}
