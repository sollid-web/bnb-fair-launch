import { readFileSync } from "node:fs";
import { join } from "node:path";
import { getAddress, isAddress, type Address, type Hex } from "viem";

export const STEP_KEYS = ["deploy", "bidA", "bidB", "close", "reveal", "launch", "requestClaim", "claim"] as const;
export type StepKey = (typeof STEP_KEYS)[number];
export type Proof = {
  sale: Address | null;
  token: Address | null;
  pool: Address | null;
  steps: Record<StepKey, Hex | null>;
};

const asAddress = (v: unknown) => (typeof v === "string" && isAddress(v) ? getAddress(v) : null);
const asHash = (v: unknown) => (typeof v === "string" && /^0x[0-9a-fA-F]{64}$/.test(v) ? (v as Hex) : null);

/** Reads the JSON block in docs/LIVE_PROOF.md at build time. Anything malformed counts as missing, never as proof. */
export function readProof(): Proof {
  const file = process.env.LIVE_PROOF_FILE ?? join(process.cwd(), "..", "docs", "LIVE_PROOF.md");
  const block = /```json\s*([\s\S]*?)```/.exec(readFileSync(/* turbopackIgnore: true */ file, "utf8"));
  if (!block) throw new Error(`${file} has no json block`);
  const raw = JSON.parse(block[1]) as { chainId?: number; steps?: Record<string, unknown> } & Record<string, unknown>;
  if (raw.chainId !== 97) throw new Error(`${file} is not for chain 97`);
  return {
    sale: asAddress(raw.sale),
    token: asAddress(raw.token),
    pool: asAddress(raw.pool),
    steps: Object.fromEntries(STEP_KEYS.map((k) => [k, asHash(raw.steps?.[k])])) as Proof["steps"],
  };
}
