# Freeze Drill

[![CI](https://github.com/Dione-b/orbit/actions/workflows/ci.yml/badge.svg)](https://github.com/Dione-b/orbit/actions/workflows/ci.yml)

**A stress test for lending pools on Stellar.** It answers one question: what happens to the pool's money if the issuer freezes or claws back the token used as collateral?

[Leia em português](README.pt-BR.md) · [How it works in detail](docs/technical.md)

> Prototype for Stellar Hacks: Full Orbit. Not audited. All transactions are on testnet, with worthless tokens.

## The problem

Many tokenized funds and bonds let their issuer **freeze** or **claw back** balances. If that happens to a token a lending pool holds as collateral, the collateral is locked or gone. **The pool does not notice, and keeps lending.**

We reproduced this on testnet, with the same pool contract that Blend v2 runs on mainnet:

1. [The issuer claws back the collateral](https://stellar.expert/explorer/testnet/tx/2047fd65304ee512f5ae74b70aa02dc9b7417ae2dbf223545c812d3141a39af4). The pool's books still show 235,000 tokens; it holds 35,000.
2. [The borrower takes out more money anyway](https://stellar.expert/explorer/testnet/tx/006c04c5a717da23d268f00485bf18ed17aa589a58b3783d2d6b23a11e82da34).

## What it does

Freeze Drill reads a pool's settings, rebuilds the pool on your machine with Blend's real contracts, and runs four scenarios. In the built-in example, with $85,000 of collateral and $54,500 of debt:

| Scenario | Debt nobody pays |
|---|---|
| Business as usual | none |
| The issuer freezes the collateral | $54,500 |
| The issuer claws back the collateral | $43,900 |
| The collateral buyer is not authorized to hold the token | $54,500 |

The loss falls first on the pool's *backstop*, its insurance fund.

**Who it is for:** people who manage a pool and need to know the risk of a token before accepting it as collateral.

![Report for the example: business as usual holds, the other three scenarios fail](docs/report.png)

## Run it

With Docker:

```bash
docker build -t freeze-drill .
docker run --rm -p 4173:4173 freeze-drill
```

Or with [Rust](https://rustup.rs) and [Node.js](https://nodejs.org) 22.18 or newer:

```bash
cd web
npm start
```

Open http://localhost:4173 and click **Use an example**, or paste a pool address. The page is in English and Portuguese. The first run takes a few minutes, because it compiles the engine.

## Check it on testnet

| Contract | Address |
|---|---|
| **Report registry, written for this project** | [`CCJ5SS…PZ6N`](https://stellar.expert/explorer/testnet/contract/CCJ5SSGB3SCJVC2BU7ZCZ3OUJ2HCZAEKMXPBRNCS3OIZ4FLH3FWAPZ6N) |
| Lending pool (Blend v2) | [`CBRJXE…ZZKY`](https://stellar.expert/explorer/testnet/contract/CBRJXE6R3OTODQRTYVRTB47YVBTDLTKJDFAIYCU4XB7JYLYHJ7NZZZKY) |
| Test RWA token, which its issuer can freeze and claw back | [`CDUXVM…CCBV`](https://stellar.expert/explorer/testnet/contract/CDUXVMBYRVYXMCIVUV6JFEMODKYX4AZW4IZDXL5INRMM4NVB76G3CCBV) |
| Test USDC | [`CBTZKQ…HIBQ`](https://stellar.expert/explorer/testnet/contract/CBTZKQGLTMJRRRNEMOEHVTCHADQCPEBP2UWWQLXQ3BBS7VCQLZUSHIBQ) |
| Price oracle | [`CBBLRT…5WYT`](https://stellar.expert/explorer/testnet/contract/CBBLRTLTZVNLHVWEVMUAZIK3KIWGJFH2KL6RUEH7CNBV3AHI4LUR5WYT) |
| Backstop | [`CB34YE…V2B3`](https://stellar.expert/explorer/testnet/contract/CB34YEI6IKCJTCHVWLV7QKAYSWKV7CLJRBDASY26IKIQMWCBNO5KV2B3) |
| Pool factory | [`CAVUHI…KFDS`](https://stellar.expert/explorer/testnet/contract/CAVUHI4QA7WWG6BRVEKR3XVYTVG3Q6PXJSYR6EGDOFNVGT46QF75KFDS) |

The report for the built-in example is registered there: [contract deployed](https://stellar.expert/explorer/testnet/tx/6019edf6841988f3d54e64b428a4145d3f7c96ad6dc01ff230ca6a2e789cec19), [report registered](https://stellar.expert/explorer/testnet/tx/f15937cd75e75900750d3c8cb371532636c440f225d0c77641549565901c556c). Run the example on the page, and it finds the record by the report's SHA-256, `82bb26d8…2701`. The contract's wasm hash, `e804730c…a160`, is the one CI prints when it builds `registry/`.

The drill, in order:

| Step | Result |
|---|---|
| Borrower opens the loan | [accepted](https://stellar.expert/explorer/testnet/tx/2c525670531d842a03df8cf200957c9328106d391b93ac03da829ccc208a3204) |
| Issuer freezes the pool's balance | [accepted](https://stellar.expert/explorer/testnet/tx/95088af128d93576d526056cbc8e794f0919f052b905a5fcdf09c8e24292d30f) |
| Borrower takes another loan | [accepted](https://stellar.expert/explorer/testnet/tx/4a259fea1da0b91ede64f896dbceae1fbcb8d8620f421c4d239d1ba77ae53782): this is the flaw |
| Depositor tries to withdraw the token | refused, error 11 |
| Issuer unfreezes the pool | [accepted](https://stellar.expert/explorer/testnet/tx/bb51d19fe164ff09797473ece595f26dcb6b4969ecd581eccbf8cfa9cdc4961e) |
| Issuer claws back 200,000 tokens | [accepted](https://stellar.expert/explorer/testnet/tx/2047fd65304ee512f5ae74b70aa02dc9b7417ae2dbf223545c812d3141a39af4) |
| Borrower takes another loan | [accepted](https://stellar.expert/explorer/testnet/tx/006c04c5a717da23d268f00485bf18ed17aa589a58b3783d2d6b23a11e82da34): this is the flaw |

**On testnet:** the freeze, the clawback, the loans that should have been refused, and the registered report. **Simulated only:** the liquidation and the resulting losses.

## How it fits together

```mermaid
flowchart LR
  pool[(Pool on Stellar)] -->|settings, issuer powers| reader["reader/"]
  reader --> engine["engine/<br>Blend contracts, 4 scenarios"]
  engine --> report[JSON report]
  report --> web["web/"]
  report -->|SHA-256| registry["registry/<br>Soroban contract"]
  web -.->|is this hash registered?| registry
```

| Folder | Content |
|---|---|
| `reader/` | reads a pool's settings and each issuer's powers |
| `engine/` | runs the simulation and writes the report |
| `web/` | the page |
| `registry/` | Soroban contract that stores the hash of each report, to prove it has not changed |
| `testnet/` | repeats the drill on testnet and registers reports |
| `spike/` | first experiments |

The same input always gives the same report, byte for byte. That is why its hash works as proof.

## From the terminal

```bash
cd engine
cargo run -- configs/testnet-rwa.json --asset RWATEST
```

In each scenario of the report, `failures` lists what went wrong:

| In the report | Meaning |
|---|---|
| `books_overstate_collateral` | the pool records more collateral than it holds |
| `borrow_accepted_after_event` | the pool kept lending after the event |
| `liquidator_cannot_exit` | the collateral buyer could not withdraw all of it |
| `bad_debt` | some debt was left that nobody paid |

To test a real pool, read it first. This only reads public data: no transactions, no keys.

```bash
cd reader
npm install
npm run --silent read -- POOL_ADDRESS > ../pool.json
cd ../engine
cargo run -- ../pool.json --asset TOKEN_CODE
```

- `--c-factor 0.75` tests a token the pool does not accept as collateral yet, counting each $100 as $75. The token must already be listed in the pool.
- `--network testnet`, in the read step, reads a testnet pool.

## Repeat the drill

```bash
cd testnet
npm install
rm deployments/testnet.json   # removes our addresses, so you create your own
npm run stack                 # installs the contracts
npm run pool                  # creates a pool with a loan
npm run drill                 # freezes and claws back the collateral
```

Test accounts are created automatically. A clawback cannot be undone, so each pool works for one drill. To repeat, run `npm run pool` and `npm run drill`.

## Limits

- It tests a fresh copy of the pool, not its users' real positions.
- The amounts and the price drop are assumptions, not forecasts.
- It only covers Blend v2 pools and classic Stellar tokens.
- The token must already be listed in the pool.
- The registry proves that a report has not changed, not that it is right.

## Tests

```bash
(cd engine && cargo test && cargo build --release)
(cd registry && cargo test)
(cd reader && npm install)
(cd web && npm install && npm test)   # needs the two steps above: engine build and reader
```

To try the registry without publishing anything, use a local Stellar network. You need Docker and [`stellar-cli`](https://developers.stellar.org/docs/tools/cli) 30 or newer.

```bash
docker run --rm -d -p 127.0.0.1:8000:8000 stellar/quickstart:testing --local --enable rpc,horizon --limits unlimited
(cd registry && stellar contract build)
(cd engine && cargo run -- configs/testnet-rwa.json --asset RWATEST > ../relatorio.json)
cd testnet && STELLAR_NETWORK=local npm run register -- ../relatorio.json
```

After restarting the local network, delete `testnet/deployments/local.json`: the old contracts no longer exist.

## License

AGPL-3.0, the same as Blend v2.
