type Kind = "sealed" | "bidder" | "public" | "none";
type Cell = [Kind, string];

const ROWS: { what: string; during: Cell; after: Cell; claim: Cell; how: string }[] = [
  {
    what: "Each bid amount",
    during: ["bidder", "Bidder only"],
    after: ["bidder", "Bidder only"],
    claim: ["bidder", "Bidder only"],
    how: "Only the bidder’s wallet is allowed to decrypt it. We have no access either.",
  },
  {
    what: "Total raised",
    during: ["sealed", "Encrypted for everyone"],
    after: ["public", "Public, verified"],
    claim: ["public", "Public, verified"],
    how: "Zama’s key network signs the total. The contract checks it with FHE.checkSignatures.",
  },
  {
    what: "Refund amount",
    during: ["none", "Not set yet"],
    after: ["bidder", "Bidder only"],
    claim: ["bidder", "Bidder only"],
    how: "Paid as an encrypted cUSDC transfer.",
  },
  {
    what: "Tokens each bidder gets",
    during: ["none", "Not set yet"],
    after: ["sealed", "Encrypted until claimed"],
    claim: ["bidder", "Bidder only"],
    how: "Paid in a private form of the token. Only what a bidder converts to trade becomes public.",
  },
  {
    what: "Flap launch, token and pool",
    during: ["none", "Not launched"],
    after: ["public", "Public"],
    claim: ["public", "Public"],
    how: "Created by the live Flap Portal in one transaction.",
  },
  {
    what: "Who bid, when, and how many",
    during: ["public", "Public"],
    after: ["public", "Public"],
    claim: ["public", "Public"],
    how: "Transactions and wallet addresses are always visible on BSC.",
  },
];

const Seal = ({ cell: [kind, text] }: { cell: Cell }) => (
  <span className={`cell ${kind}`}>
    <span>{text}</span>
  </span>
);

export function PrivacyMatrix() {
  return (
    <section>
      <h2>Who can see what</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="Privacy table">
        <table>
          <thead>
            <tr>
              <th scope="col">Information</th>
              <th scope="col">During bidding</th>
              <th scope="col">After bidding closes</th>
              <th scope="col">After that bidder claims</th>
              <th scope="col">Why</th>
            </tr>
          </thead>
          <tbody>
            {ROWS.map((r) => (
              <tr key={r.what}>
                <th scope="row">{r.what}</th>
                <td><Seal cell={r.during} /></td>
                <td><Seal cell={r.after} /></td>
                <td><Seal cell={r.claim} /></td>
                <td className="how">{r.how}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="note">
        Three limits. If a bidder converts all their tokens to public ones, anyone can work out their bid. Someone could add empty
        bids to reach the minimum number of bidders, which can expose a lone real bid as the total. And a limit per
        wallet does not stop one person from using several wallets.
      </p>
    </section>
  );
}
