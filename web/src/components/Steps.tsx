"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { parseUnits, type Hex } from "viem";
import { CUSDC, EXPLORER, fmtTokens, fmtUsdc, loadAmount, publicClient, short, STAGES, USDC, usdcAbi, ZERO_HANDLE, type Stage } from "@/lib/chain";
import { cusdcFor, decryptOwnBid, encryptBid, encryptTestBid, fetchKmsProof, type EncryptedBid } from "@/lib/fhe";
import { saleAbi } from "@/lib/saleAbi";
import { explain, send } from "@/lib/wallet";
import type { Ctx } from "./Console";

/** Runs one action at a time, showing the current stage and any plain-language error. */
function useAction(refresh: () => Promise<void>) {
  const [progress, setProgress] = useState<string>();
  const [error, setError] = useState<string>();
  const run = async (fn: (say: (s: string) => void) => Promise<void>) => {
    setError(undefined);
    setProgress("Starting…");
    try {
      await fn(setProgress);
      await refresh();
    } catch (e) {
      setError(explain(e));
    } finally {
      setProgress(undefined);
    }
  };
  const status = (
    <div aria-live="polite">
      {progress && <p className="progress">{progress}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
  return { run, busy: progress !== undefined, status };
}

const Step = ({ title, children }: { title: string; children: ReactNode }) => (
  <li>
    <h3>{title}</h3>
    {children}
  </li>
);

const past = (s: Stage | undefined, than: Stage) => s !== undefined && s !== "Failed" && STAGES.indexOf(s) > STAGES.indexOf(than);
const readHandle = (sale: Hex, fn: "totalDemandHandle") => publicClient.readContract({ address: sale, abi: saleAbi, functionName: fn });

export function BidStep({ sale, state, now, buyer, needWallet, refresh }: Ctx) {
  const { run, busy, status } = useAction(refresh);
  const [text, setText] = useState("80");
  const [sealed, setSealed] = useState<EncryptedBid & { amount: bigint; submitted?: Hex }>();
  const [own, setOwn] = useState<bigint>();
  const [invalid, setInvalid] = useState<string>();
  const open = state?.stage === "Open" && now < state.endTime;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{1,7}(\.\d{1,6})?$/.test(text) || Number(text) === 0) {
      setInvalid("Enter an amount above 0, with up to 6 decimals.");
      return;
    }
    const amount = parseUnits(text, 6);
    if (open && state.maxBid && amount > state.maxBid) {
      setInvalid(`Enter ${fmtUsdc(state.maxBid)} or less. That is the most one wallet can bid in this sale.`);
      return;
    }
    setInvalid(undefined);
    setSealed(undefined);
    void run(async (say) => {
      if (!open || !sale) {
        say("Encrypting in your browser and getting Zama’s input proof. The first time can take 20 seconds or more.");
        setSealed({ ...(await encryptTestBid(amount, sale ?? CUSDC)), amount });
        return;
      }
      say("Connecting your wallet");
      const w = await needWallet();
      const load = loadAmount(state, amount);
      say(`1 of 5: minting ${fmtUsdc(load).replace("cUSDC", "free test USDC")}. Confirm in your wallet.`);
      await send(w, { address: USDC, abi: usdcAbi, functionName: "mint", args: [w.address, load] });
      say("2 of 5: allowing the test USDC to be wrapped. Confirm in your wallet.");
      const cusdc = await cusdcFor(w.client);
      await cusdc.shield(load, { onApprovalSubmitted: () => say("3 of 5: wrapping it into confidential cUSDC. Confirm in your wallet.") });
      if (!(await cusdc.isOperator(w.address, sale))) {
        say("4 of 5: letting the sale collect your bid for the next 2 days. Confirm in your wallet.");
        await cusdc.setOperator(sale, Math.floor(Date.now() / 1000) + 172_800);
      }
      say("5 of 5: encrypting your bid in this browser, then confirm in your wallet.");
      const bid = await encryptBid(w.client, w.address, sale, amount);
      const submitted = await send(w, { address: sale, abi: saleAbi, functionName: "bid", args: [bid.handle, bid.proof] });
      setSealed({ ...bid, amount, submitted });
    });
  };

  return (
    <Step title="Encrypt & Submit Bid">
      <p>
        {open
          ? "Your amount is encrypted in this browser before it is sent. You need a little tBNB for gas; the test USDC is free."
          : state
            ? "Bidding has ended. You can still encrypt a test bid to see what the chain would have received. Nothing is sent on-chain."
            : "Bidding opens when the sale is deployed. Until then, encrypt a test bid with Zama’s live testnet service. No wallet is needed and nothing is sent on-chain."}
      </p>
      <form onSubmit={submit} noValidate>
        <label htmlFor="amount">Bid amount in cUSDC</label>
        <div className="row">
          <input id="amount" inputMode="decimal" autoComplete="off" value={text} onChange={(e) => setText(e.target.value)} aria-invalid={!!invalid} aria-describedby="amount-error" />
          <button disabled={busy}>{open ? "Encrypt & submit bid" : "Encrypt a test bid"}</button>
        </div>
        <p id="amount-error" className="error">{invalid}</p>
        {open && (
          <p className="note">
            {state.maxBid
              ? `Loading cUSDC is public, so every bidder loads the same ${fmtUsdc(state.maxBid)}. It does not show your bid.`
              : `Loading cUSDC is public, so it is done in steps of ${fmtUsdc(state.cap)}. It shows a rough size, not your bid.`}{" "}
            What you don’t bid stays in your wallet.
          </p>
        )}
      </form>
      {status}
      {sealed && (
        <dl className="envelope">
          <div>
            <dt>You see</dt>
            <dd>{fmtUsdc(sealed.amount)}</dd>
          </div>
          <div>
            <dt>{sealed.submitted ? "The chain sees" : "The chain would see"}</dt>
            <dd className="tint"><code>{sealed.handle}</code></dd>
          </div>
          <div>
            <dt>Zama input proof</dt>
            <dd>{(sealed.proof.length - 2) / 2} bytes{sealed.submitted && <>, <a href={`${EXPLORER}/tx/${sealed.submitted}`}>view the bid on BscScan</a></>}</dd>
          </div>
        </dl>
      )}
      {sale && buyer && buyer.bidHandle !== ZERO_HANDLE && (
        <p>
          {own === undefined ? (
            <button className="quiet" disabled={busy} onClick={() => run(async (say) => {
              say("Sign the request in your wallet to decrypt your own bid. This is free.");
              setOwn(await decryptOwnBid((await needWallet()).client, sale, buyer.bidHandle));
            })}>Decrypt my bid</button>
          ) : (
            <>Your bid is {fmtUsdc(own)}. Only your wallet could decrypt this.</>
          )}
        </p>
      )}
    </Step>
  );
}

export function RevealStep({ sale, state, now, needWallet, refresh }: Ctx) {
  const { run, busy, status } = useAction(refresh);
  const ended = state?.stage === "Open" && now >= state.endTime;

  const reveal = () => run(async (say) => {
    if (!sale || !state) return;
    const w = await needWallet();
    if (state.stage === "Open") {
      say("Step 1/2: Request KMS proof. Confirm in your wallet to close bidding.");
      await send(w, { address: sale, abi: saleAbi, functionName: "close" });
      const { stage } = await publicClient.readContract({ address: sale, abi: saleAbi, functionName: "stage" }).then((s) => ({ stage: STAGES[s] }));
      if (stage === "Failed") return; // too few bidders: nothing is revealed
    }
    say("Step 1/2: Request KMS proof. Zama’s key network is decrypting the total.");
    const p = await fetchKmsProof(await readHandle(sale, "totalDemandHandle"));
    say(`Step 2/2: Submit proof on-chain. The total is ${fmtUsdc(p.value)}. Confirm in your wallet.`);
    await send(w, { address: sale, abi: saleAbi, functionName: "revealTotal", args: [p.encoded, p.proof] });
  });

  return (
    <Step title="Reveal Total Raised">
      {past(state?.stage, "Closed") ? (
        <p>
          Total raised: <strong>{fmtUsdc(state!.totalDemand)}</strong>, checked on-chain against Zama’s signatures. Individual bids were not revealed.
        </p>
      ) : state?.stage === "Failed" ? (
        <p>The sale missed its minimum or timed out, so every bidder can take back their full bid below.</p>
      ) : (
        <>
          <p>After bidding ends, anyone can do this. It takes two transactions:</p>
          <ul>
            <li>Step 1/2: Request KMS proof. This closes bidding and asks Zama’s key network to decrypt the total only.</li>
            <li>Step 2/2: Submit proof on-chain. The contract rejects any total the key network did not sign.</li>
          </ul>
          {(ended || state?.stage === "Closed") && <button disabled={busy} onClick={reveal}>Reveal total raised</button>}
        </>
      )}
      {status}
    </Step>
  );
}

export function LaunchStep({ sale, state, needWallet, refresh }: Ctx) {
  const { run, busy, status } = useAction(refresh);
  return (
    <Step title="Launch on Flap">
      {sale && state?.stage === "Launched" ? (
        <p>
          The token is live. <a href={`${EXPLORER}/token/${state.token}`}>Token {short(state.token)}</a>,{" "}
          <a href={`${EXPLORER}/address/${state.pool}`}>pool {short(state.pool)}</a>
        </p>
      ) : (
        <p>
          One transaction creates the token through the Flap Portal, fills its trading pool, sets aside the bidders’ tokens and burns any that
          went unsold.
        </p>
      )}
      {sale && state?.stage === "Revealed" && (
        <button disabled={busy} onClick={() => run(async (say) => {
          const w = await needWallet();
          say("Launching through the Flap Portal. Confirm in your wallet.");
          await send(w, { address: sale, abi: saleAbi, functionName: "launchOnFlap" });
        })}>Launch on Flap</button>
      )}
      {status}
    </Step>
  );
}

export function ClaimStep({ sale, state, wallet, buyer, needWallet, refresh }: Ctx) {
  const { run, busy, status } = useAction(refresh);
  const [got, setGot] = useState<bigint>();
  const hasBid = buyer && buyer.bidHandle !== ZERO_HANDLE;

  const claim = () => run(async (say) => {
    const w = await needWallet();
    if (!sale || !buyer) return;
    if (!buyer.requested) {
      say("Step 1/2: Request KMS proof. Confirm in your wallet. Any refund is sent to you encrypted in this transaction.");
      await send(w, { address: sale, abi: saleAbi, functionName: "requestClaim" });
    }
    say("Step 1/2: Request KMS proof. Zama’s key network is decrypting your token amount.");
    const p = await fetchKmsProof(await publicClient.readContract({ address: sale, abi: saleAbi, functionName: "allocHandle", args: [w.address] }));
    say("Step 2/2: Submit proof on-chain. Confirm in your wallet to receive your tokens.");
    await send(w, { address: sale, abi: saleAbi, functionName: "claim", args: [w.address, p.encoded, p.proof] });
    setGot(p.value * 10n ** 12n);
  });

  const refund = () => run(async (say) => {
    const w = await needWallet();
    if (!sale) return;
    say("Returning your full bid as an encrypted transfer. Confirm in your wallet.");
    await send(w, { address: sale, abi: saleAbi, functionName: "refund" });
  });

  let body: ReactNode = (
    <>
      <p>After launch, each bidder collects their tokens in two transactions:</p>
      <ul>
        <li>Step 1/2: Request KMS proof. If the sale was oversubscribed, your unused cUSDC comes back encrypted.</li>
        <li>Step 2/2: Submit proof on-chain. Your tokens arrive, and the token amount becomes public.</li>
      </ul>
    </>
  );
  if (sale && (state?.stage === "Launched" || state?.stage === "Failed")) {
    const failed = state.stage === "Failed";
    if (!wallet) {
      body = (
        <>
          {body}
          <button disabled={busy} onClick={() => run(async (say) => { say("Connecting your wallet"); await needWallet(); })}>
            Connect wallet to check my bid
          </button>
        </>
      );
    } else if (!buyer) body = <p>Checking this wallet’s bid…</p>;
    else if (!hasBid) body = <p>This wallet did not bid in this sale, so there is nothing to claim.</p>;
    else if (buyer.claimed) body = <p>{got === undefined ? "You have claimed your tokens." : `You received ${fmtTokens(got)} tokens.`}</p>;
    else if (buyer.refunded) body = <p>Your full bid was returned as an encrypted transfer.</p>;
    else if (failed) body = <button disabled={busy} onClick={refund}>Refund my bid</button>;
    else body = <>{body}<button disabled={busy} onClick={claim}>Claim tokens & refund</button></>;
  }

  return (
    <Step title="Claim Tokens & Refund">
      {body}
      {status}
    </Step>
  );
}
