# Run SealedSale on your own computer

This makes a private copy of BSC testnet on your computer. It costs nothing, needs no wallet, and sends nothing to the real testnet.
Never paste one of your own private keys anywhere: the scripts make their own play wallets.

## Set up once

Windows: open PowerShell as administrator, run `wsl --install`, restart, open **Ubuntu**, and type everything below there.
Mac or Linux: use the normal terminal.

```bash
# Foundry and Node 22. On Ubuntu, first run: sudo apt update && sudo apt install -y git curl
curl -L https://foundry.paradigm.xyz | bash && ~/.foundry/bin/foundryup
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh" && nvm install 22

# The project
git clone -b private-claims https://github.com/sollid-web/bnb-fair-launch
cd bnb-fair-launch/contracts
~/.foundry/bin/forge soldeer install && git submodule update --init --recursive
cd ../ops && npm ci && cd ../web && npm ci && cd ../ops
```

## 1. Run every check

```bash
node local.mjs rehearse
```

It runs successful sales, failed sales and theft attempts, and should end with `45 passed, 0 failed`.

## 2. Try the website

```bash
node local.mjs web 3
```

Wait for `Ready`, then open http://localhost:3000. The sale stays open for 3 minutes. Bid, wait for it to end, then reveal, launch, claim
and convert. Press Ctrl+C in the terminal to stop.

## What this does not prove

Zama's official test library plays the off-chain encryption and key network here, so nothing is truly encrypted. Only a run on the real
testnet proves that part.
