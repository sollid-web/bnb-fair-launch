// SealedSale operator script (BSC testnet, chain 97). With LOCAL_RPC set, the same commands run on the local copy of the
// testnet that ops/local.mjs starts, with separate throwaway keys and records.
// Keys live outside the repo in ~/.sealedsale/*.json (chmod 600) and are never printed or logged.
// Every transaction hash is appended to ops/.state.json and printed with its BscScan link.
//
//   node sealedsale.mjs preflight [handle]   zero-cost: real KMS proof for an existing public handle,
//                                            checked with FHE.checkSignatures in a deployless eth_call
//   node sealedsale.mjs encrypt-check        zero-cost: real relayer input proof for an euint64
//   node sealedsale.mjs buyers               create buyer-a, buyer-b and buyer-c test keys (addresses only are shown)
//   node sealedsale.mjs balances             tBNB of deployer and buyers
//   node sealedsale.mjs fund-buyers [tbnb]   deployer -> each buyer holding less than this, gas money only (default 0.005)
//   (deploy: forge script script/Deploy.s.sol, see contracts/script/Deploy.s.sol)
//   node sealedsale.mjs bid <a|b|c> <usdc>   load the fixed amount of cUSDCMock, set operator, encrypt, bid
//   node sealedsale.mjs close                after endTime; marks the encrypted total publicly decryptable
//   node sealedsale.mjs reveal               relayer proof for the total -> revealTotal
//   node sealedsale.mjs launch               launchOnFlap (live Flap Portal)
//   node sealedsale.mjs claim <a|b|c>        tokens in private form + encrypted refund, one transaction
//   node sealedsale.mjs convert <a|b|c> <n>  turn n private tokens into public ones (that amount becomes public)
//   node sealedsale.mjs refund <a|b|c>       failed sale: the buyer's whole bid back as an encrypted transfer
//   node sealedsale.mjs withdraw-reserve     failed sale: the pool deposit back to the deployer
//   node sealedsale.mjs proof                rewrite docs/LIVE_PROOF.md from the recorded transactions
//   node sealedsale.mjs status               sale state, handles, token, pool
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { createPublicClient, createWalletClient, http, encodeAbiParameters, encodeDeployData, parseAbi, parseEther, formatEther, decodeAbiParameters, getAddress } from "viem";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { bscTestnet as viemBsc } from "viem/chains";
import { pathToFileURL } from "node:url";
import { ZamaSDK, MemoryStorage, cleartext } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { node } from "@zama-fhe/sdk/node";
import { bscTestnet as zamaBsc } from "@zama-fhe/sdk/chains";

const LOCAL = !!process.env.LOCAL_RPC;
if (LOCAL && !/^http:\/\/127\.0\.0\.1:\d+$/.test(process.env.LOCAL_RPC)) throw new Error("LOCAL_RPC must be on this computer");
const RPC = process.env.LOCAL_RPC ?? process.env.BSC_RPC ?? "https://bsc-testnet-rpc.publicnode.com";
const CONTRACTS = new URL("../contracts/", import.meta.url);

// The SDK's bscTestnet preset points at an RPC this environment cannot reach; override it.
const fheChain = { ...zamaBsc, network: RPC, ...(LOCAL && { executorAddress: "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08" }) };
const chain = { ...viemBsc, rpcUrls: { default: { http: [RPC] } } };
export const publicClient = createPublicClient({ chain, transport: http(RPC), ...(LOCAL && { pollingInterval: 100 }) });

export function sdkFor(account) {
  const walletClient = createWalletClient({ account, chain, transport: http(RPC) });
  return new ZamaSDK(createConfig({
    chains: [fheChain],
    publicClient,
    walletClient,
    storage: new MemoryStorage(),
    relayers: { [fheChain.id]: LOCAL ? cleartext() : node() },
  }));
}

function artifact(path) {
  return JSON.parse(readFileSync(new URL(path, CONTRACTS), "utf8"));
}

const KMS_ERRORS = { "0x6475522d": "KMSInvalidSigner", "0xcf6c44e9": "InvalidKMSSignatures", "0xa9c7f24c": "KMSSignatureThresholdNotReached", "0x5704836e": "KMSZeroSignature" };

// Runs FHE.checkSignatures(handles, cleartexts, proof) on chain 97 without deploying anything.
export async function kmsCheck(handles, abiEncodedCleartexts, decryptionProof) {
  const a = artifact("out/KmsProofCheck.sol/KmsProofCheck.json");
  const data = encodeDeployData({ abi: a.abi, bytecode: a.bytecode.object, args: [handles, abiEncodedCleartexts, decryptionProof] });
  try {
    await publicClient.call({ data });
    return { ok: true };
  } catch (e) {
    let d = e; while (d && !d.data && d.cause) d = d.cause;
    const raw = typeof d?.data === "string" ? d.data : d?.data?.data;
    return { ok: false, reason: raw ? `${KMS_ERRORS[raw.slice(0, 10)] ?? "revert"} ${raw.slice(0, 10)}` : (e.shortMessage ?? e.message).split("\n")[0] };
  }
}

async function preflight(given) {
  // SealedRate job 2 (0xbd076E72...) bestRate: euint64 marked publicly decryptable on BSC testnet.
  const handle = given ?? "0xad3b9ef13c215bf33688a4546e3139ad04eb230ee8ff00000000000000610500";
  const sdk = sdkFor(privateKeyToAccount(generatePrivateKey())); // ephemeral, unfunded, never stored
  console.log("relayer:", fheChain.relayerUrl, " rpc:", RPC, " block:", await publicClient.getBlockNumber());
  console.log("handle:", handle);

  const t0 = Date.now();
  const r = await sdk.decryption.decryptPublicValues([handle]);
  console.log(`decryptPublicValues: ${Date.now() - t0} ms`);
  console.log("  clear value          :", String(r.clearValues[handle] ?? Object.values(r.clearValues)[0]));
  console.log("  abiEncodedClearValues:", r.abiEncodedClearValues);
  console.log("  decryptionProof bytes:", (r.decryptionProof.length - 2) / 2);

  const good = await kmsCheck([handle], r.abiEncodedClearValues, r.decryptionProof);
  console.log("FHE.checkSignatures (real proof)    :", good.ok ? "PASS" : `FAIL ${good.reason}`);

  const clear = BigInt(r.abiEncodedClearValues);
  const tampered = encodeAbiParameters([{ type: "uint256" }], [clear + 1n]);
  const bad = await kmsCheck([handle], tampered, r.decryptionProof);
  console.log("FHE.checkSignatures (cleartext + 1) :", bad.ok ? "UNEXPECTED PASS" : `REVERTS as expected (${bad.reason})`);

  if (!good.ok || bad.ok) process.exit(1);
  console.log("PREFLIGHT PASS");
}

// ── Keys and state ──────────────────────────────────────────────────────────
const KEYDIR = `${homedir()}/.sealedsale${LOCAL ? "-local" : ""}`;
export const STATE = new URL(LOCAL ? ".state.local.json" : ".state.json", import.meta.url);
const EXPLORER = LOCAL ? "local:" : "https://testnet.bscscan.com";

export function loadAccount(name) {
  const f = `${KEYDIR}/${name}.json`;
  if (!existsSync(f)) throw new Error(`missing key file ${f} (run: node sealedsale.mjs buyers)`);
  const j = JSON.parse(readFileSync(f, "utf8"));
  return privateKeyToAccount((Array.isArray(j) ? j[0] : j).private_key);
}
export const who = (x) => ({ a: "buyer-a", b: "buyer-b", c: "buyer-c", deployer: "deployer" })[x] ?? (() => { throw new Error(`unknown wallet ${x}`); })();

function state() { return existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { txs: [] }; }
function saveState(s) { writeFileSync(STATE, JSON.stringify(s, null, 2) + "\n"); }

export function saleAddress() {
  const s = state();
  if (s.sale) return s.sale;
  const f = new URL(`${LOCAL ? "cache/local-broadcast" : "broadcast"}/Deploy.s.sol/97/run-latest.json`, CONTRACTS);
  if (!existsSync(f)) throw new Error("no deployment found (contracts/broadcast/Deploy.s.sol)");
  const run = JSON.parse(readFileSync(f, "utf8"));
  const tx = run.transactions.find((t) => t.contractName === "SealedSale" && t.transactionType === "CREATE");
  s.sale = getAddress(tx.contractAddress);
  s.deployTx = tx.hash;
  // The deploy script also deploys the token factory (first time only), and mints and approves the pool deposit.
  s.txs.push(...run.transactions.filter((t) => t !== tx).map((t) => ({ step: t.function ? `pool deposit: ${t.function.split("(")[0]} Flap test USD` : `deploy ${t.contractName}`, hash: t.hash, status: "success" })));
  saveState(s);
  return s.sale;
}

export const SALE_ABI = artifact("out/SealedSale.sol/SealedSale.json").abi;
export const CUSDC = "0xbD875FBC6048461f703691793049Da082CeF9e78";
export const USDC = "0xF468c93b4F9c5Fc72698d0674B7C5c61ceD124DC";
const ERC20_ABI = parseAbi([
  "function mint(address to, uint256 amount)",
  "function balanceOf(address) view returns (uint256)",
]);

export async function send(step, account, req) {
  const wallet = createWalletClient({ account, chain, transport: http(RPC) });
  const { request } = await publicClient.simulateContract({ account, ...req });
  const hash = await wallet.writeContract(request);
  return record(step, account, hash);
}

async function record(step, account, hash) {
  const rc = await publicClient.waitForTransactionReceipt({ hash });
  const s = state();
  s.txs.push({ step, from: account.address, hash, block: Number(rc.blockNumber), gasUsed: Number(rc.gasUsed), status: rc.status });
  saveState(s);
  console.log(`${rc.status === "success" ? "ok " : "REVERTED"} ${step}  ${EXPLORER}/tx/${hash}  gas ${rc.gasUsed}`);
  if (rc.status !== "success") throw new Error(`${step} reverted on-chain`);
  return rc;
}

export const read = (functionName, args = []) => publicClient.readContract({ address: saleAddress(), abi: SALE_ABI, functionName, args });
const STAGES = ["Open", "Closed", "Revealed", "Launched", "Failed"];

// Relayer public decryption of one handle, checked locally against the KMS before any gas is spent.
export async function provenValue(handle) {
  const sdk = sdkFor(privateKeyToAccount(generatePrivateKey()));
  const r = await sdk.decryption.decryptPublicValues([handle]);
  const chk = await kmsCheck([handle], r.abiEncodedClearValues, r.decryptionProof);
  if (!chk.ok) throw new Error(`relayer proof failed the KMS check: ${chk.reason}`);
  return { value: BigInt(r.abiEncodedClearValues), abi: r.abiEncodedClearValues, proof: r.decryptionProof };
}

// ── Subcommands ─────────────────────────────────────────────────────────────
async function encryptCheck() {
  const acct = privateKeyToAccount(generatePrivateKey());
  const target = "0x000000000000000000000000000000000000dEaD";
  const r = await sdkFor(acct).encrypt({ values: [{ type: "euint64", value: 123n }], contractAddress: target, userAddress: acct.address });
  console.log("encrypted handle:", r.encryptedValues[0], " inputProof bytes:", (r.inputProof.length - 2) / 2);
  console.log("ENCRYPT CHECK PASS");
}

async function buyers() {
  mkdirSync(KEYDIR, { recursive: true, mode: 0o700 });
  for (const n of ["buyer-a", "buyer-b", "buyer-c"]) {
    const f = `${KEYDIR}/${n}.json`;
    if (!existsSync(f)) {
      const pk = generatePrivateKey();
      writeFileSync(f, JSON.stringify([{ address: privateKeyToAccount(pk).address, private_key: pk }]), { mode: 0o600 });
    }
    console.log(n, loadAccount(n).address);
  }
}

async function balances() {
  for (const n of ["deployer", "buyer-a", "buyer-b", "buyer-c"]) {
    if (!existsSync(`${KEYDIR}/${n}.json`)) continue;
    const a = loadAccount(n).address;
    console.log(n.padEnd(8), a, formatEther(await publicClient.getBalance({ address: a })), "tBNB");
  }
}

async function fundBuyers(tbnb = "0.005") {
  const amount = parseEther(tbnb);
  const dep = loadAccount("deployer");
  const wallet = createWalletClient({ account: dep, chain, transport: http(RPC) });
  for (const n of ["buyer-a", "buyer-b", "buyer-c"]) {
    const to = loadAccount(n).address;
    if ((await publicClient.getBalance({ address: to })) >= amount) { console.log(`skip ${n}, it has enough`); continue; }
    const hash = await wallet.sendTransaction({ to, value: amount });
    const rc = await publicClient.waitForTransactionReceipt({ hash });
    const s = state(); s.txs.push({ step: `fund ${n}`, from: dep.address, hash, block: Number(rc.blockNumber), status: rc.status }); saveState(s);
    console.log(`ok fund ${n} ${formatEther(amount)} tBNB  ${EXPLORER}/tx/${hash}`);
  }
}

async function bid(x, usdc) {
  const name = who(x);
  const amount = BigInt(Math.round(Number(usdc) * 1e6)); // 6 decimals
  if (!(amount > 0n)) throw new Error("usage: bid <a|b|c> <usdc amount>");
  const acct = loadAccount(name);
  const sale = saleAddress();
  // Wrapping is public, so every bidder loads the same amount: the wallet limit, or the cap when there is none.
  const load = (await read("maxBidPerWallet")) || (await read("cap"));
  await send(`${name} mint USDCMock`, acct, { address: USDC, abi: ERC20_ABI, functionName: "mint", args: [acct.address, load] });
  const sdk = sdkFor(acct);
  const cusdc = sdk.createWrappedToken(CUSDC);
  let approval;
  const wrap = await cusdc.shield(load, { onApprovalSubmitted: (hash) => { approval = hash; } }).finally(() => approval && record(`${name} approve cUSDCMock`, acct, approval));
  await record(`${name} wrap to cUSDCMock`, acct, wrap.txHash);
  if (!(await cusdc.isOperator(acct.address, sale))) {
    const op = await cusdc.setOperator(sale, Math.floor(Date.now() / 1000) + 2 * 86400);
    await record(`${name} setOperator(sale)`, acct, op.txHash);
  }
  const enc = await sdk.encrypt({ values: [{ type: "euint64", value: amount }], contractAddress: sale, userAddress: acct.address });
  await send(`${name} bid (encrypted)`, acct, { address: sale, abi: SALE_ABI, functionName: "bid", args: [enc.encryptedValues[0], enc.inputProof] });
  console.log(`${name} bid handle:`, await read("bidHandle", [acct.address]));
}

async function close() {
  await send("close", loadAccount("deployer"), { address: saleAddress(), abi: SALE_ABI, functionName: "close" });
  console.log("stage:", STAGES[await read("stage")], " total handle:", await read("totalDemandHandle"));
}

async function reveal() {
  const h = await read("totalDemandHandle");
  const p = await provenValue(h);
  console.log("relayer total:", Number(p.value) / 1e6, "cUSDC (KMS proof verified off-chain)");
  await send("revealTotal", loadAccount("deployer"), { address: saleAddress(), abi: SALE_ABI, functionName: "revealTotal", args: [p.abi, p.proof] });
  console.log("stage:", STAGES[await read("stage")], " totalDemand:", Number(await read("totalDemand")) / 1e6);
}

async function launch() {
  await send("launchOnFlap", loadAccount("deployer"), { address: saleAddress(), abi: SALE_ABI, functionName: "launchOnFlap" });
  console.log("token:", await read("token"), " private form:", await read("confidentialToken"), " pool:", await read("pool"));
}

/** A buyer's private token balance (6 decimals), decrypted with that buyer's own key. */
export async function privateTokens(name) {
  const acct = loadAccount(who(name));
  return sdkFor(acct).createWrappedToken(await read("confidentialToken")).balanceOf(acct.address);
}

async function claim(x) {
  const name = who(x);
  await send(`${name} claim (encrypted)`, loadAccount(name), { address: saleAddress(), abi: SALE_ABI, functionName: "claim" });
  console.log(`${name} private tokens:`, Number(await privateTokens(x)) / 1e6, "(decrypted with the buyer's own key)");
}

async function convert(x, tokens) {
  const name = who(x);
  const amount = BigInt(Math.round(Number(tokens) * 1e6));
  if (!(amount > 0n)) throw new Error("usage: convert <a|b|c> <tokens>");
  const acct = loadAccount(name);
  const wrapped = sdkFor(acct).createWrappedToken(await read("confidentialToken"));
  let request;
  const done = await wrapped.unshield(amount, { onUnwrapSubmitted: (hash) => { request = hash; } })
    .finally(() => request && record(`${name} convert: request`, acct, request));
  await record(`${name} convert: finish`, acct, done.txHash);
  console.log(`${name} public token balance:`, formatEther(await publicClient.readContract({ address: await read("token"), abi: ERC20_ABI, functionName: "balanceOf", args: [acct.address] })));
}

async function refund(x) {
  const name = who(x);
  await send(`${name} refund (encrypted)`, loadAccount(name), { address: saleAddress(), abi: SALE_ABI, functionName: "refund" });
}

async function withdrawReserve() {
  await send("withdrawReserve", loadAccount("deployer"), { address: saleAddress(), abi: SALE_ABI, functionName: "withdrawReserve" });
}

async function status() {
  const sale = saleAddress();
  const out = { sale, stage: STAGES[await read("stage")], bidders: await read("bidderCount"), endTime: new Date(Number(await read("endTime")) * 1000).toISOString() };
  for (const f of ["maxBidPerWallet", "totalDemand", "token", "confidentialToken", "pool", "quoteToken", "liquidityReserve"]) out[f] = String(await read(f));
  out.totalDemandHandle = await read("totalDemandHandle");
  console.log(out);
}

// Rewrites docs/LIVE_PROOF.md (read by the web app) from recorded txs, after re-checking every receipt on chain 97.
async function proof() {
  const sale = saleAddress();
  const s = state();
  const find = (step) => s.txs.findLast((t) => t.step === step && t.status === "success")?.hash ?? null;
  const steps = {
    deploy: s.deployTx, bidA: find("buyer-a bid (encrypted)"), bidB: find("buyer-b bid (encrypted)"), close: find("close"),
    reveal: find("revealTotal"), launch: find("launchOnFlap"), claim: find("buyer-a claim (encrypted)"), convert: find("buyer-a convert: finish"),
  };
  const rows = [];
  for (const [step, hash] of [["deploy", s.deployTx], ...s.txs.map((t) => [t.step, t.hash])]) {
    const rc = await publicClient.getTransactionReceipt({ hash });
    if (rc.status !== "success") throw new Error(`${step} ${hash} is not successful on-chain`);
    rows.push(`| ${step} | ${rc.blockNumber} | [${hash}](${EXPLORER}/tx/${hash}) |`);
  }
  const launched = STAGES[await read("stage")] === "Launched";
  const token = launched ? await read("token") : null;
  const pool = launched ? await read("pool") : null;
  const confidentialToken = launched ? await read("confidentialToken") : null;
  const done = Object.values(steps).every(Boolean);
  const contracts = [["SealedSale", sale], ["Launched token", token], ["Its private form (ERC-7984)", confidentialToken], ["Flap pool", pool], ["cUSDCMock", CUSDC], ["Flap Portal v1.3.0", "0x000042108465206185A077Edc3F3fd2b49060000"]]
    .filter(([, a]) => a).map(([n, a]) => `| ${n} | [${a}](${EXPLORER}/address/${a}) |`);
  writeFileSync(process.env.LIVE_PROOF_FILE ?? new URL(LOCAL ? ".local-proof.md" : "../docs/LIVE_PROOF.md", import.meta.url), `# ${LOCAL ? "Local rehearsal, NOT live proof" : "Live proof on BSC testnet"} (chain 97)

**Status: ${done ? "complete" : "in progress"}.** Generated by \`node ops/sealedsale.mjs proof\`, which re-checks every receipt on chain 97.

| Contract | Address |
|---|---|
${contracts.join("\n")}

| Step | Block | Transaction |
|---|---|---|
${rows.join("\n")}

The web app reads this block at build time:

\`\`\`json
${JSON.stringify({ chainId: 97, sale, token, confidentialToken, pool, steps }, null, 2)}
\`\`\`
`);
  console.log("wrote the live proof file, complete:", done);
}

export const cmds = {
  proof,
  preflight, "encrypt-check": encryptCheck, buyers, balances, "fund-buyers": fundBuyers,
  bid, close, reveal, launch, claim, convert, refund, "withdraw-reserve": withdrawReserve, status,
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...args] = process.argv.slice(2);
  if (!cmds[cmd]) { console.error(`usage: node sealedsale.mjs <${Object.keys(cmds).join("|")}>`); process.exit(2); }
  // The SDK keeps worker threads alive after a call, so exit explicitly once the command is done.
  try { await cmds[cmd](...args); process.exit(0); } catch (e) { console.error("ERROR:", e.shortMessage ?? e.message); process.exit(1); }
}
