// Uso: npm run read -- <pool> [--network mainnet|testnet] > pool.json
import { parseArgs } from "node:util";
import { StrKey } from "@stellar/stellar-sdk";
import { connect, isNetwork } from "./network.ts";
import { readPool } from "./pool.ts";

const { values: { network }, positionals: [pool] } = parseArgs({
  allowPositionals: true,
  options: { network: { type: "string", default: "mainnet" } },
});
if (!pool || !StrKey.isValidContract(pool) || !isNetwork(network)) {
  console.error("uso: npm run read -- <endereço do pool> [--network mainnet|testnet]");
  process.exit(2);
}
console.log(await readPool(connect(network), pool));
