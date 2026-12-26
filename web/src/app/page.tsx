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
        <p className="lead">A token sale where nobody can see your bid.</p>
        <p>
          In a public sale, everyone watches the bids arrive. Big bids scare off or sway other buyers, and bots copy them. Here every bid
          is encrypted, so there is nothing to watch or copy.
        </p>
        <ol className="how-it-works">
          <li><strong>Bid.</strong> Your amount is encrypted in your browser. Not even the seller can see it.</li>
          <li><strong>Reveal.</strong> When bidding ends, only the total becomes public.</li>
          <li><strong>Launch.</strong> Every bidder pays the same price, and the token goes live on Flap.</li>
          <li><strong>Claim.</strong> Your tokens and refund arrive, still encrypted.</li>
        </ol>
        <p className="note">Runs on BSC testnet with free test money.</p>
      </header>
      <Console sale={proof.sale} />
      <ProofBanner proof={proof} />
      <PrivacyMatrix />
      <footer>
        <a href="https://github.com/sollid-web/bnb-fair-launch">Source code and tests on GitHub</a>
      </footer>
    </main>
  );
}
