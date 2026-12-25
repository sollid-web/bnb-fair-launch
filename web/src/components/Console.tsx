"use client";

import { useCallback, useEffect, useState } from "react";
import type { Address } from "viem";
import {
  EXPLORER, floorUsd, fmtQuote, fmtTokens, fmtUsd, fmtUsdc, LOCAL_RPC, PLANNED, PORTAL, quoteName, readBuyer, readPortal, readSale, reserveUsd, short, ZERO_HANDLE,
  type BuyerState, type PortalState, type SaleState,
} from "@/lib/chain";
import { releaseSdk } from "@/lib/fhe";
import { connectWallet, explain, type Wallet } from "@/lib/wallet";
import { BidStep, ClaimStep, LaunchStep, RevealStep } from "./Steps";

export type Ctx = {
  sale: Address | null;
  state?: SaleState;
  now: number;
  wallet?: Wallet;
  buyer?: BuyerState;
  /** Returns the connected wallet, asking to connect only when an action needs it. */
  needWallet: () => Promise<Wallet>;
  refresh: () => Promise<void>;
};

const Fact = ({ name, children }: { name: string; children: React.ReactNode }) => (
  <div>
    <dt>{name}</dt>
    <dd>{children}</dd>
  </div>
);

export function Console({ sale }: { sale: Address | null }) {
  const [portal, setPortal] = useState<PortalState>();
  const [state, setState] = useState<SaleState>();
  const [wallet, setWallet] = useState<Wallet>();
  const [buyer, setBuyer] = useState<BuyerState>();
  const [error, setError] = useState<string>();
  const [now, setNow] = useState(0);
  const address = wallet?.address;

  const refresh = useCallback(async () => {
    try {
      const reading = sale ? readSale(sale) : undefined;
      const [p, s, b] = await Promise.all([
        Promise.resolve(reading).then((r) => readPortal((r ?? PLANNED).quote)),
        reading,
        reading && sale && address ? reading.then((r) => readBuyer(sale, r, address)) : undefined,
      ]);
      setPortal(p);
      setState(s);
      setBuyer(b);
      setNow(Math.floor(Date.now() / 1000));
      setError(undefined);
    } catch (e) {
      setError(explain(e));
    }
  }, [sale, address]);

  useEffect(() => {
    const first = setTimeout(refresh, 0);
    const poll = setInterval(refresh, 10_000);
    return () => {
      clearTimeout(first);
      clearInterval(poll);
    };
  }, [refresh]);

  // Drop the wallet and stop its SDK when the account changes; stop any SDK when the page closes this view.
  useEffect(() => {
    if (!wallet) return;
    const changed = (accounts: readonly string[]) => {
      if (accounts[0]?.toLowerCase() !== wallet.address.toLowerCase()) setWallet(undefined);
    };
    window.ethereum?.on?.("accountsChanged", changed);
    return () => {
      window.ethereum?.removeListener?.("accountsChanged", changed);
      releaseSdk(wallet.client);
    };
  }, [wallet]);
  useEffect(() => () => releaseSdk(), []);

  const needWallet = async () => {
    if (wallet) return wallet;
    const w = await connectWallet();
    setWallet(w);
    return w;
  };

  const settings = state ?? (sale ? undefined : PLANNED);
  const total = settings && settings.saleSupply + settings.poolSupply;
  const pct = (part: bigint) => `${Number((part * 100n) / total!)}%`;
  const have = settings && portal && reserveUsd(settings, portal.priceUsd);
  const need = settings && floorUsd(settings);
  const ctx: Ctx = { sale, state, now, wallet, buyer, needWallet, refresh };

  return (
    <section className="console">
      <h2>Sale and launch</h2>
      {LOCAL_RPC && (
        <p className="note">This is a private copy of the testnet on your computer. Nothing here is live, and BscScan can’t show it.</p>
      )}
      <div className="columns">
        <aside>
          <h3>{sale ? "Live sale settings" : "Settings for the first live sale"}</h3>
          {settings ? (
            <dl>
              <Fact name="Token supply">{pct(settings.poolSupply)} to the Flap pool, {pct(settings.saleSupply)} to bidders</Fact>
              <Fact name="Sale cap">{fmtUsdc(settings.cap)}</Fact>
              <Fact name="Minimum raise">{fmtUsdc(settings.minRaise)}</Fact>
              <Fact name="Minimum bidders">{settings.minBidders}</Fact>
              <Fact name="Most one wallet can bid">{settings.maxBid ? fmtUsdc(settings.maxBid) : "No limit"}</Fact>
              <Fact name="Tokens for sale">{fmtTokens(settings.saleSupply)}</Fact>
              {state && (
                <>
                  <Fact name="Stage">{state.stage}</Fact>
                  <Fact name="Bidders so far">{state.bidders}</Fact>
                  <Fact name="Bidding ends">{new Date(state.endTime * 1000).toLocaleString()}</Fact>
                </>
              )}
            </dl>
          ) : (
            <p>Reading the sale contract…</p>
          )}
          {!sale && <p className="note">These come from the deploy script. They will be read from the contract once it is live.</p>}

          <h3>Flap launch check</h3>
          {portal && settings && have !== undefined && need !== undefined ? (
            <>
              <p className={have >= need && portal.enabled && !portal.creationPaused ? "verdict ok" : "verdict bad"}>
                {have < need
                  ? `The pool needs ${fmtUsd(need - have)} more to launch`
                  : portal.enabled && !portal.creationPaused
                    ? "The pool deposit clears Flap’s minimum"
                    : "Flap has paused launches"}
              </p>
              <dl>
                <Fact name="Pool deposit">{fmtQuote(settings.reserve, settings.quote)}, worth {fmtUsd(have)}</Fact>
                <Fact name="Flap minimum">{fmtUsd(need)}</Fact>
                <Fact name={`Flap’s price for ${quoteName(settings.quote)}`}>{fmtUsd(portal.priceUsd)}</Fact>
              </dl>
              <p className="note">
                Price read from the <a href={`${EXPLORER}/address/${PORTAL}`}>Flap Portal</a> at block {portal.block.toString()}. The minimum
                follows Flap’s published rule: $750 × total supply ÷ tokens in the pool.
              </p>
            </>
          ) : (
            !error && <p>Reading the Flap Portal…</p>
          )}
          {error && (
            <p className="error" role="alert">
              Could not read BSC testnet: {error} Retrying every 10 seconds.
            </p>
          )}
          {wallet && (
            <p className="note">
              Connected wallet {short(wallet.address)}
              {buyer && buyer.bidHandle !== ZERO_HANDLE ? ", which has a bid in this sale." : ", with no bid in this sale."}
            </p>
          )}
        </aside>

        <ol className="steps">
          <BidStep {...ctx} />
          <RevealStep {...ctx} />
          <LaunchStep {...ctx} />
          <ClaimStep {...ctx} />
        </ol>
      </div>
    </section>
  );
}
