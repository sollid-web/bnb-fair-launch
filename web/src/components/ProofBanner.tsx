"use client";

import { useEffect, useState } from "react";
import type { Hex } from "viem";
import { EXPLORER, publicClient, short } from "@/lib/chain";
import type { Proof, StepKey } from "@/lib/proof";

const GROUPS: { name: string; txs: { key: StepKey; label: string }[] }[] = [
  { name: "Bid", txs: [{ key: "bidA", label: "First encrypted bid" }, { key: "bidB", label: "Second encrypted bid" }] },
  { name: "Reveal", txs: [{ key: "close", label: "Close bidding" }, { key: "reveal", label: "Submit KMS proof of the total" }] },
  { name: "Launch", txs: [{ key: "launch", label: "Launch through Flap Portal" }] },
  { name: "Claim", txs: [{ key: "requestClaim", label: "Encrypted refund, request claim" }, { key: "claim", label: "Submit proof, receive tokens" }] },
];

function TxLink({ hash, label }: { hash: Hex; label: string }) {
  const [result, setResult] = useState<string>();
  useEffect(() => {
    let live = true;
    publicClient
      .getTransactionReceipt({ hash })
      .then((r) => live && setResult(r.status === "success" ? `Confirmed in block ${r.blockNumber}` : "Failed on-chain"))
      .catch(() => undefined); // the link still lets anyone check it
    return () => {
      live = false;
    };
  }, [hash]);
  return (
    <li>
      <a href={`${EXPLORER}/tx/${hash}`} target="_blank" rel="noreferrer">
        {label}
      </a>
      <span>{result ?? short(hash)}</span>
    </li>
  );
}

export function ProofBanner({ proof }: { proof: Proof }) {
  const keys = GROUPS.flatMap((g) => g.txs.map((t) => t.key));
  const recorded = keys.filter((k) => proof.steps[k]).length;

  if (recorded === 0) {
    return (
      <section className="proof pending" aria-label="Live proof">
        <h2>Pending live BSC testnet run</h2>
        <p>
          No sale has run on the live chain yet. When it has, this banner will link to the BscScan transaction for each step: bid,
          reveal, launch and claim.
        </p>
      </section>
    );
  }

  return (
    <section className="proof" aria-label="Live proof">
      <h2>{recorded === keys.length ? "Full sale completed on live BSC testnet" : `Live BSC testnet run in progress: ${recorded} of ${keys.length} transactions recorded`}</h2>
      <ol className="chain">
        {GROUPS.map((g) => (
          <li key={g.name}>
            <h3>{g.name}</h3>
            <ul>
              {g.txs.map(({ key, label }) => {
                const hash = proof.steps[key];
                return hash ? <TxLink key={key} hash={hash} label={label} /> : <li key={key}>{label}: pending</li>;
              })}
            </ul>
          </li>
        ))}
      </ol>
      <p className="addresses">
        {proof.sale && <a href={`${EXPLORER}/address/${proof.sale}`}>Sale contract {short(proof.sale)}</a>}
        {proof.token && <a href={`${EXPLORER}/token/${proof.token}`}>Launched token {short(proof.token)}</a>}
        {proof.pool && <a href={`${EXPLORER}/address/${proof.pool}`}>Flap pool {short(proof.pool)}</a>}
      </p>
    </section>
  );
}
