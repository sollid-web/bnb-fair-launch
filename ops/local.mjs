// A private copy of BSC testnet on this computer, for finding mistakes before anything is deployed.
//
//   node local.mjs rehearse   run full sales, failed sales and theft attempts, then print pass or fail for each check
//   node local.mjs rehearse 1 only the popular sale, conversions and thefts (use 2 for the other sales)
//   node local.mjs web [min]  start the copy, open a sale for this many minutes (default 10) and run the website on it
//
// Real: our contracts, deploy script, operator script and website, and the testnet's own Flap, cUSDCMock and Zama
// contracts, copied by anvil. Stand-in: Zama's official test library plays the off-chain encryption and key network,
// so nothing is truly encrypted here. Keys are throwaways in ~/.sealedsale-local.
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { promisify } from "node:util";
import { createPublicClient, encodeAbiParameters, http, parseAbi } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bscTestnet } from "viem/chains";
import { findUnwrapRequested } from "@zama-fhe/sdk";

const PORT = process.env.LOCAL_PORT ?? "8545";
const RPC = `http://127.0.0.1:${PORT}`;
const FORK_RPC = process.env.BSC_RPC ?? "https://bsc-testnet-rpc.publicnode.com";
const CONTRACTS = new URL("../contracts/", import.meta.url);
const KEYDIR = `${homedir()}/.sealedsale-local`;
const PROOF = new URL(".local-proof.md", import.meta.url);
const FLAP_USD = "0x190C989D5665a0e404B444b53CAE9AbCfb600157";
const DEAD = "0x000000000000000000000000000000000000dEaD";
const PATH = `${homedir()}/.foundry/bin:${process.env.PATH}`;

const client = createPublicClient({ chain: { ...bscTestnet, rpcUrls: { default: { http: [RPC] } } }, transport: http(RPC, { timeout: 60_000 }) });
const rpc = (method, ...params) => client.request({ method, params });
const artifact = (name) => JSON.parse(readFileSync(new URL(`out/${name}.sol/${name}.json`, CONTRACTS), "utf8"));
// Keeps local results out of the live deployment records and Foundry's cache of the real testnet, which has the same
// chain number. Must not block: anvil stalls when this process stops reading its output.
const forge = async (args, env = {}) => {
  try {
    await promisify(execFile)("forge", args, { cwd: CONTRACTS, env: { ...process.env, PATH, FOUNDRY_NO_STORAGE_CACHING: "true", FOUNDRY_BROADCAST: "cache/local-broadcast", ...env }, maxBuffer: 2 ** 26 });
  } catch (e) {
    throw new Error(`forge ${args.slice(0, 2).join(" ")} failed:\n${e.stdout ?? ""}${e.stderr ?? e.message}`);
  }
};

// ── Start and stop ──────────────────────────────────────────────────────────
const children = [];
function stop() {
  for (const c of children.splice(0)) c.kill();
}
process.on("exit", stop);
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => process.exit(130));

async function startChain() {
  if (await rpc("eth_chainId").then(() => true, () => false)) throw new Error(`something is already running on port ${PORT}. Stop it, or set LOCAL_PORT to another number.`);
  console.log("Building the contracts");
  await forge(["build"]);
  console.log("Copying BSC testnet to this computer");
  let log = "";
  const node = spawn("anvil", ["--fork-url", FORK_RPC, "--port", PORT], { env: { ...process.env, PATH } });
  children.push(node);
  let gone;
  node.on("error", (e) => { gone = e.message; });
  node.on("exit", (code) => { gone ??= `anvil stopped (code ${code})`; });
  for (const out of [node.stdout, node.stderr]) out.on("data", (d) => { log = (log + d).slice(-4000); });
  for (let i = 0; !(await rpc("eth_chainId").then(() => true, () => false)); i++) {
    if (gone || i > 60) throw new Error(`the local chain did not start: ${gone ?? "timed out"}\n${log}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  console.log("Adding Zama's test library to it");
  await forge(["script", "script/LocalChain.s.sol"], { BNB_SMART_CHAIN_TESTNET_RPC_URL: RPC });
  const changed = JSON.parse(readFileSync(new URL("cache/local-chain.json", CONTRACTS), "utf8"));
  for (const [address, { code, nonce, storage }] of Object.entries(changed)) {
    if (!code || code === "0x") continue;
    await rpc("anvil_setCode", address, code);
    await rpc("anvil_setNonce", address, nonce ?? "0x1");
    await Promise.all(Object.entries(storage ?? {}).map(([slot, value]) => rpc("anvil_setStorageAt", address, slot, value)));
  }
  // The library pauses Forge's gas meter around its own bookkeeping. Outside Forge that address is empty and the call
  // reverts, so give it code that does nothing (a single STOP).
  await rpc("anvil_setCode", "0x7109709ECfa91a80626fF3989D68f67F5b1DD12D", "0x00");
}

/** Creates local keys with play money. Returns the operator script in local mode. */
async function setUp() {
  mkdirSync(KEYDIR, { recursive: true, mode: 0o700 });
  for (const n of ["deployer", "buyer-a", "buyer-b", "buyer-c"]) {
    const f = `${KEYDIR}/${n}.json`;
    if (!existsSync(f)) {
      const pk = generatePrivateKey();
      writeFileSync(f, JSON.stringify([{ address: privateKeyToAccount(pk).address, private_key: pk }]), { mode: 0o600 });
    }
    await rpc("anvil_setBalance", JSON.parse(readFileSync(f, "utf8"))[0].address, "0x56bc75e2d63100000"); // 100
  }
  process.env.LOCAL_RPC = RPC;
  return import("./sealedsale.mjs");
}

let factory;
/** Deploys a new sale with the real deploy script and makes it the one the operator script works on. */
async function newSale(op, seconds) {
  rmSync(op.STATE, { force: true });
  await forge(["script", "script/Deploy.s.sol", "--rpc-url", RPC, "--broadcast", "--slow"], {
    DEPLOYER_KEY: JSON.parse(readFileSync(`${KEYDIR}/deployer.json`, "utf8"))[0].private_key,
    DURATION_SECONDS: String(seconds),
    ...(factory && { TOKEN_FACTORY: factory }),
  });
  op.saleAddress();
  factory = await op.read("tokenFactory");
}

async function passTime(seconds) {
  await rpc("evm_increaseTime", seconds);
  await rpc("evm_mine");
}

// ── Checks ──────────────────────────────────────────────────────────────────
let passed = 0;
const failures = [];
function check(what, ok, detail = "") {
  if (ok) passed++; else failures.push(`${what} ${detail}`);
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${what}${ok ? "" : `  ${detail}`}`);
}
const same = (what, got, want) => check(what, got === want, `got ${got}, expected ${want}`);

/** Passes only if the action is refused for the expected reason. Any other error is a failure, not a lucky pass. */
async function refused(what, reason, action) {
  try {
    await action();
    check(what, false, "it was allowed");
  } catch (e) {
    let text = "";
    for (let x = e; x; x = x.cause) text += `${x.name} ${x.message}\n`;
    check(what, reason.test(text), `refused, but for another reason: ${text.slice(0, 300)}`);
  }
}

async function rehearse(part) {
  if (part && !["1", "2"].includes(part)) throw new Error("usage: node local.mjs rehearse [1|2]");
  const op = await setUp();
  const { cmds, read } = op;
  const account = (x) => op.loadAccount(op.who(x));
  const money = (x) => op.sdkFor(account(x)).createWrappedToken(op.CUSDC).balanceOf(account(x).address);
  const erc20 = (token, owner) => client.readContract({ address: token, abi: parseAbi(["function balanceOf(address) view returns (uint256)"]), functionName: "balanceOf", args: [owner] });
  const stage = async () => ["Open", "Closed", "Revealed", "Launched", "Failed"][await read("stage")];
  const quiet = async (fn) => { const l = console.log; console.log = () => {}; try { return await fn(); } finally { console.log = l; } };
  const run = (cmd, ...args) => quiet(() => cmds[cmd](...args));
  const decryptAs = (x, handle, contractAddress) => op.sdkFor(account(x)).decryption.decryptValues([{ encryptedValue: handle, contractAddress }]);
  const NOT_ALLOWED = /not (authorized|allowed|entitled|permitted)|NotEntitled|NotAllowed|ACL/i;
  const load = 100_000_000n; // every buyer loads the wallet limit, 100 cUSDC

  const before = {};

  if (part !== "2") {
    console.log("\n1. A popular sale: A bids 80, B tries 1,000, C bids 100");
    await newSale(op, 600);
    Object.assign(before, { a: await money("a"), b: await money("b"), c: await money("c"), deployer: await money("deployer") });
    await run("bid", "a", "80");
    await refused("the seller can't read A's bid", NOT_ALLOWED, async () => decryptAs("deployer", await read("bidHandle", [account("a").address]), op.saleAddress()));
    await run("bid", "b", "1000");
    await run("bid", "c", "100");
    await refused("nobody can read the total while bidding is open", NOT_ALLOWED, async () => op.provenValue(await read("totalDemandHandle")));
    await refused("bidding can't be closed early", /SaleNotEnded/, () => run("close"));
    await passTime(601);
    await refused("a late bid is rejected", /SaleEnded/, () => run("bid", "a", "10"));
    before.a += load; // the late bid had already loaded cUSDC, which stays in A's wallet
    await run("close");
    const total = await op.provenValue(await read("totalDemandHandle"));
    // 0x6475522d is KMSInvalidSigner, raised by Zama's contract, so our ABI has no name for it.
    await refused("a forged total is rejected", /0x6475522d/, () =>
      quiet(() => op.send("forged reveal", account("c"), { address: op.saleAddress(), abi: op.SALE_ABI, functionName: "revealTotal", args: [encodeAbiParameters([{ type: "uint256" }], [total.value + 1n]), total.proof] })));
    await run("reveal");
    same("the total is 280, so B's 1,000 counted as 100", await read("totalDemand"), 280_000_000n);
    await run("launch");
    const token = await read("token");
    const priv = await read("confidentialToken");
    const pool = await read("pool");
    same("the seller was paid 200 cUSDC", (await money("deployer")) - before.deployer, 200_000_000n);
    same("the Flap pool holds the 1,000 test dollars", await erc20(FLAP_USD, pool), 1_000n * 10n ** 18n);
    same("the Flap pool holds 800,000 tokens", await erc20(token, pool), 800_000n * 10n ** 18n);
    same("all 200,000 sold tokens back the private form", await erc20(token, priv), 200_000n * 10n ** 18n);
    for (const x of ["a", "b", "c"]) await run("claim", x);
    for (const [x, bid] of [["a", 80_000_000n], ["b", 100_000_000n], ["c", 100_000_000n]]) {
      const X = x.toUpperCase();
      same(`${X} received the exact token share, privately`, await op.privateTokens(x), (bid * 200_000_000_000n) / 280_000_000n);
      same(`${X} got the exact refund`, (await money(x)) - before[x], load - bid + (bid * 80_000_000n) / 280_000_000n);
      same(`${X} has no public tokens to give the bid away`, await erc20(token, account(x).address), 0n);
  }
  const confidential = { address: priv, abi: artifact("ConfidentialLaunchToken").abi };
  const hidden = await client.readContract({ ...confidential, functionName: "confidentialBalanceOf", args: [account("a").address] });
  await refused("the seller can't read A's tokens", NOT_ALLOWED, () => decryptAs("deployer", hidden, priv));
  await refused("another buyer can't read A's tokens", NOT_ALLOWED, () => decryptAs("b", hidden, priv));
  await refused("the public can't read A's tokens", NOT_ALLOWED, () => op.provenValue(hidden));
  await refused("nobody can claim twice", /AlreadyClaimed/, () => run("claim", "a"));

  console.log("\n2. Turning private tokens into public ones");
  await run("convert", "a", "10000");
  same("A converted 10,000 tokens", await erc20(token, account("a").address), 10_000n * 10n ** 18n);
  same("the rest of A's tokens stay private", await op.privateTokens("a"), 57_142_857_142n - 10_000_000_000n);
  await run("convert", "b", "71428.571428");
  same("B converted everything, with no tax or loss", await erc20(token, account("b").address), 71_428_571_428n * 10n ** 12n);
  await refused("nobody can convert more than they hold", /Insufficient/i, () => run("convert", "c", "100000"));

  console.log("\n3. Theft attempts by someone with no right to the tokens");
  const txs = JSON.parse(readFileSync(op.STATE, "utf8")).txs;
  const receipt = await client.getTransactionReceipt({ hash: txs.find((t) => t.step === "buyer-a convert: request").hash });
  const event = findUnwrapRequested(receipt.logs);
  const finalize = async (id) => {
    const p = await op.provenValue(id);
    return quiet(() => op.send("theft", account("c"), { ...confidential, functionName: "finalizeUnwrap", args: [id, p.value, p.proof] }));
  };
  await refused("reusing A's conversion proof", /InvalidUnwrapRequest/, () => finalize(event.unwrapRequestId ?? event.encryptedAmount));
  await refused("using the sale's public total as a proof", /InvalidUnwrapRequest/, async () => finalize(await read("totalDemandHandle")));
  await refused("moving A's private tokens", /ERC7984Unauthorized/, () =>
    quiet(() => op.send("theft", account("c"), { ...confidential, functionName: "confidentialTransfer", args: [account("c").address, hidden] })));
  same("every remaining private token is still backed", (await erc20(token, priv)) / 10n ** 12n >= (await op.privateTokens("a")) + (await op.privateTokens("c")), true);
  await run("proof");
  const gas = Math.max(...txs.map((t) => t.gasUsed ?? 0));
  check(`the biggest transaction uses ${gas.toLocaleString("en-US")} gas, under the 16,777,216 limit`, gas < 2 ** 24);
  }

  if (part !== "1") {
    console.log("\n4. A quiet sale that still succeeds: A bids 60, B bids 70");
    await newSale(op, 600);
    before.a = await money("a");
    await run("bid", "a", "60");
    await run("bid", "b", "70");
    await passTime(601);
    await run("close");
    await run("reveal");
    await run("launch");
    await run("claim", "a");
    same("A received 60,000 tokens for 60 cUSDC", await op.privateTokens("a"), 60_000_000_000n);
    same("A got no refund, because the whole bid was used", (await money("a")) - before.a, 40_000_000n);
    same("the 70,000 unsold tokens were burned", await erc20(await read("token"), DEAD), 70_000n * 10n ** 18n);

    console.log("\n5. A sale that misses its minimum: 30 + 40, and it needs 100");
    await newSale(op, 600);
    before.a = await money("a");
    const deposit = await erc20(FLAP_USD, account("deployer").address);
    await run("bid", "a", "30");
    await run("bid", "b", "40");
    await passTime(601);
    await run("close");
    await run("reveal");
    same("the sale failed", await stage(), "Failed");
    await refused("a failed sale can't launch", /WrongStage/, () => run("launch"));
    await run("refund", "a");
    same("A got the whole bid back", (await money("a")) - before.a, load);
    await refused("nobody can take a second refund", /AlreadyRefunded/, () => run("refund", "a"));
    await run("withdraw-reserve");
    same("the seller got the pool deposit back", (await erc20(FLAP_USD, account("deployer").address)) - deposit, 1_000n * 10n ** 18n);

    console.log("\n6. Only one bidder");
    await newSale(op, 600);
    before.a = await money("a");
    await run("bid", "a", "90");
    await passTime(601);
    await run("close");
    same("the sale failed", await stage(), "Failed");
    await refused("the lone bid was not revealed", NOT_ALLOWED, async () => op.provenValue(await read("totalDemandHandle")));
    await run("refund", "a");
    same("the bidder got everything back", (await money("a")) - before.a, load);

    console.log("\n7. Everyone walks away after bidding closes");
    await newSale(op, 600);
    before.b = await money("b");
    await run("bid", "a", "80");
    await run("bid", "b", "80");
    await passTime(601);
    await run("close");
    const giveUp = () => quiet(() => op.send("fail after timeout", account("b"), { address: op.saleAddress(), abi: op.SALE_ABI, functionName: "failAfterTimeout" }));
    await refused("the sale can't be cancelled before 7 days", /SettlementNotTimedOut/, giveUp);
    await passTime(7 * 86_400);
    await giveUp();
    await run("refund", "b");
    same("after 7 days any buyer can get everything back", (await money("b")) - before.b, load);
  }

  console.log(`\n${passed} passed, ${failures.length} failed`);
  for (const f of failures) console.log(`  FAIL  ${f}`);
  return failures.length ? 1 : 0;
}

async function web(minutes = "10") {
  if (!(Number(minutes) >= 1)) throw new Error("usage: node local.mjs web [minutes]");
  const op = await setUp();
  // Real chains make blocks all the time and keep real time. By default anvil does neither, and then permits signed in
  // the browser are refused as "from the future". The 10 seconds cover the time between blocks.
  await rpc("evm_setTime", Math.floor(Date.now() / 1000) + 10);
  await newSale(op, Math.round(Number(minutes) * 60));
  await op.cmds.bid("c", "100");
  await rpc("evm_setIntervalMining", 1);
  writeFileSync(PROOF, `Local rehearsal, not live proof.\n\n\`\`\`json\n${JSON.stringify({ chainId: 97, sale: op.saleAddress(), steps: {} })}\n\`\`\`\n`);
  const a = JSON.parse(readFileSync(`${KEYDIR}/buyer-a.json`, "utf8"))[0];
  console.log(`
Ready. A ${minutes}-minute sale is open and another buyer has already bid.

  Website  http://localhost:3000   (wait for "Ready" below, then open it)
  You are  buyer A, ${a.address}

You don't need MetaMask: the site signs with a play wallet that only exists on this computer.
Press Ctrl+C here to stop everything.
`);
  const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", "3000"], {
    cwd: new URL("../web/", import.meta.url), stdio: "inherit",
    env: { ...process.env, NEXT_PUBLIC_LOCAL_RPC: RPC, NEXT_PUBLIC_LOCAL_KEY: a.private_key, LIVE_PROOF_FILE: PROOF.pathname },
  });
  children.push(next);
  return new Promise((r) => next.on("exit", (code) => r(code ?? 0)));
}

const mode = { rehearse, web }[process.argv[2]];
if (!mode) {
  console.error("usage: node local.mjs <rehearse|web>");
  process.exit(2);
}
try {
  await startChain();
  process.exit(await mode(...process.argv.slice(3)));
} catch (e) {
  console.error("\nSTOPPED:");
  for (let x = e; x; x = x.cause) console.error(x.stack ?? x);
  process.exit(1);
}
