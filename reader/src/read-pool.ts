// Lê a configuração de um pool Blend v2 e os poderes de cada emissor. Só leitura.
// Uso: npm run read -- <pool> [--network mainnet|testnet] > pool.json
import { parseArgs } from "node:util";
import {
  Account, Address, Contract, Networks, StrKey, TransactionBuilder, rpc, scValToNative, xdr,
} from "@stellar/stellar-sdk";

const NETWORKS = {
  mainnet: {
    rpc: "https://mainnet.sorobanrpc.com", passphrase: Networks.PUBLIC,
    horizon: "https://horizon.stellar.org",
  },
  testnet: {
    rpc: "https://soroban-testnet.stellar.org", passphrase: Networks.TESTNET,
    horizon: "https://horizon-testnet.stellar.org",
  },
} as const;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { network: { type: "string", default: "mainnet" } },
});
const pool = positionals[0];
const network = values.network as keyof typeof NETWORKS;
if (!pool || !StrKey.isValidContract(pool) || !NETWORKS[network]) {
  console.error("uso: npm run read -- <endereço do pool> [--network mainnet|testnet]");
  process.exit(2);
}
const net = NETWORKS[network];
const server = new rpc.Server(net.rpc);
// Conta inexistente: a simulação não confere saldo nem sequência.
const reader = new Account(StrKey.encodeEd25519PublicKey(Buffer.alloc(32)), "0");

/** Repete só quando o RPC público limita a taxa. */
async function withRetry<T>(work: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (e) {
      if (attempt === 6 || !/429|Too Many/i.test(String(e))) throw e;
      await new Promise((r) => setTimeout(r, 800 * attempt));
    }
  }
}

async function call<T>(id: string, method: string, ...args: xdr.ScVal[]): Promise<T> {
  const tx = new TransactionBuilder(reader, { fee: "100", networkPassphrase: net.passphrase })
    .addOperation(new Contract(id).call(method, ...args)).setTimeout(60).build();
  const sim = await withRetry(() => server.simulateTransaction(tx));
  if (rpc.Api.isSimulationError(sim)) throw new Error(`${method} em ${id}: ${sim.error}`);
  return scValToNative(sim.result!.retval) as T;
}

/** Valor de uma entrada de dados de contrato, ou null se ela não existir. */
async function contractValue(id: string, key: xdr.ScVal): Promise<xdr.ScVal | null> {
  try {
    const { val } = await withRetry(() => server.getContractData(id, key, rpc.Durability.Persistent));
    return val.type === "contractData" ? val.contractData.val : null;
  } catch (e) {
    if ((e as { code?: number }).code === 404) return null;
    throw e;
  }
}

const address = (id: string) => new Address(id).toScVal();

interface Powers { authRequired: boolean; authRevocable: boolean; clawbackEnabled: boolean }

async function issuerPowers(issuer: string): Promise<Powers> {
  const res = await fetch(`${net.horizon}/accounts/${issuer}`);
  if (!res.ok) throw new Error(`Horizon ${res.status} para o emissor ${issuer}`);
  const { flags } = (await res.json()) as { flags: Record<string, boolean> };
  return {
    authRequired: flags.auth_required!, authRevocable: flags.auth_revocable!,
    clawbackEnabled: flags.auth_clawback_enabled!,
  };
}

/** Saldo do pool no SAC. `clawback` é gravado quando o saldo nasce e vale mais que a flag atual. */
async function poolBalance(asset: string) {
  const key = xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Balance"), address(pool!)]);
  const value = await contractValue(asset, key);
  if (!value) return null; // o pool nunca recebeu este ativo
  const { amount, authorized, clawback } = scValToNative(value) as
    { amount: bigint; authorized: boolean; clawback: boolean };
  return { amount, authorized, clawback };
}

interface Reserve {
  config: Record<string, number | bigint | boolean>;
  data: { b_rate: bigint; d_rate: bigint; b_supply: bigint; d_supply: bigint };
}

async function readReserve(asset: string, oracle: string) {
  const RATE = 10n ** 12n;
  const [name, reserve, price] = await Promise.all([
    call<string>(asset, "name"),
    call<Reserve>(pool!, "get_reserve", address(asset)),
    call<{ price: bigint; timestamp: bigint } | null>(
      oracle, "lastprice", xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Stellar"), address(asset)]),
    ),
  ]);
  const [code, issuer] = name.split(":");
  const classic = issuer !== undefined && StrKey.isValidEd25519PublicKey(issuer);
  const native = name === "native";
  const [powers, balance] = await Promise.all([
    classic ? issuerPowers(issuer) : null,
    classic || native ? poolBalance(asset) : null,
  ]);
  const { b_supply, b_rate, d_supply, d_rate } = reserve.data;
  return {
    asset, code: native ? "XLM" : code, issuer: classic ? issuer : null, native, powers,
    price: price?.price ?? null,
    priceTimestamp: price ? Number(price.timestamp) : null,
    config: reserve.config,
    supplied: (b_supply * b_rate) / RATE,
    borrowed: (d_supply * d_rate) / RATE,
    poolBalance: balance,
  };
}

const [config, reserveList, ledger, instance] = await Promise.all([
  call<{ oracle: string; bstop_rate: number; max_positions: number; min_collateral: bigint; status: number }>(pool, "get_config"),
  call<string[]>(pool, "get_reserve_list"),
  server.getLatestLedger(),
  contractValue(pool, xdr.ScVal.scvLedgerKeyContractInstance()),
]);
if (instance?.type !== "scvContractInstance") throw new Error(`${pool} não existe em ${network}`);
const { executable, storage } = instance.instance;
if (executable.type !== "contractExecutableWasm") throw new Error(`${pool} não é um pool`);
const stored = (key: string): string => {
  const entry = storage?.find((s) => scValToNative(s.key) === key);
  if (!entry) throw new Error(`${pool} não tem o campo ${key}; é um pool Blend v2?`);
  return scValToNative(entry.val) as string;
};
const backstop = stored("Backstop");

const [oracleDecimals, backstopData] = await Promise.all([
  call<number>(config.oracle, "decimals"),
  call<{ tokens: bigint; q4w_pct: bigint; token_spot_price: bigint }>(backstop, "pool_data", address(pool)),
]);
const reserves = [];
for (const asset of reserveList) reserves.push(await readReserve(asset, config.oracle));

const output = {
  schema: 1, network, pool, name: stored("Name"),
  ledger: ledger.sequence, poolWasm: Buffer.from(executable.wasmHash.toBytes()).toString("hex"),
  status: config.status, oracleDecimals, backstopTakeRate: config.bstop_rate,
  maxPositions: config.max_positions, minCollateral: config.min_collateral,
  // LP × preço à vista, em USDC com 7 casas.
  backstopUsdc: (backstopData.tokens * backstopData.token_spot_price) / 10n ** 7n,
  backstopQueuedPct: Number(backstopData.q4w_pct) / 1e7,
  reserves,
};
console.log(JSON.stringify(output, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2));
