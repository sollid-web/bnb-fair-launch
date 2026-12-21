import { Console } from "@/components/Console";
import { PrivacyMatrix } from "@/components/PrivacyMatrix";
import { ProofBanner } from "@/components/ProofBanner";
import { readProof } from "@/lib/proof";

export default function Page() {
  const proof = readProof();
  return (
    <main>
      <header className="top">
        <h1>SealedSale</h1>
        <p>
          A token sale where bids stay encrypted. When bidding ends, only the total is revealed, and the token launches on Flap.
          Runs on BSC testnet with test money.
        </p>
      </header>
      <ProofBanner proof={proof} />
      <PrivacyMatrix />
      <Console sale={proof.sale} />
      <footer>
        <a href="https://github.com/sollid-web/bnb-fair-launch">Source code, tests and design notes on GitHub</a>
      </footer>
    </main>
  );
}
