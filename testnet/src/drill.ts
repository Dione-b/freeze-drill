// Simulado ao vivo: o emissor congela e depois confisca a garantia do pool mais recente.
// O confisco é irreversível, então cada pool serve para um simulado só.
import { writeFileSync } from "node:fs";
import type { Keypair } from "@stellar/stellar-sdk";
import { invoke, loadAccounts, read, readDeployment, units } from "./chain.ts";
import { REQUEST, SCENARIO } from "./pool.ts";

interface Step { step: string; ok: boolean; tx?: string; error?: string }
interface Reserve { data: { b_rate: bigint; b_supply: bigint; d_rate: bigint; d_supply: bigint } }

const EXTRA_BORROW = 1_000;
const RATE_SCALE = 10n ** 12n;

const d = readDeployment();
const pool = d.pools.at(-1)?.id;
if (!pool) throw new Error("rode `npm run pool` antes");
const { RWA, USDC } = d.contracts;
const { issuer, lender, borrower } = await loadAccounts();
const steps: Step[] = [];

async function attempt(step: string, action: () => Promise<{ hash: string }>): Promise<void> {
  let result: Step;
  try {
    result = { step, ok: true, tx: (await action()).hash };
  } catch (e) {
    const text = e instanceof Error ? e.message : String(e);
    result = { step, ok: false, error: text.match(/Error\(\w+, #?\w+\)/)?.[0] ?? text.slice(0, 200) };
  }
  steps.push(result);
  console.log(result.ok ? "ACEITO  " : "RECUSADO", step, result.tx ?? result.error);
}

const submit = (who: Keypair, request_type: number, address: string, amount: number) =>
  invoke(who, pool, "submit", {
    from: who.publicKey(), spender: who.publicKey(), to: who.publicKey(),
    requests: [{ request_type, address, amount: units(amount) }],
  });
const authorize = (authorized: boolean) =>
  invoke(issuer, RWA, "set_authorized", { id: pool, authorize: authorized });

/** Compara o que a contabilidade do pool espera ter com o saldo real no token. */
async function books() {
  const [{ data }, real] = await Promise.all([
    read<Reserve>(lender, pool!, "get_reserve", { asset: RWA }),
    read<bigint>(lender, RWA, "balance", { id: pool }),
  ]);
  const expected = (data.b_supply * data.b_rate - data.d_supply * data.d_rate) / RATE_SCALE;
  const tokens = (n: bigint) => Number(n) / 1e7;
  return { esperado: tokens(expected), real: tokens(real), buraco: tokens(expected - real) };
}

const before = await books();
await attempt("emissor congela o pool", () => authorize(false));
await attempt("devedor toma mais emprestado com a garantia congelada",
  () => submit(borrower, REQUEST.borrow, USDC, EXTRA_BORROW));
await attempt("depositante saca RWA com o pool congelado",
  () => submit(lender, REQUEST.withdrawCollateral, RWA, 1_000));
await attempt("emissor descongela o pool", () => authorize(true));
await attempt("emissor confisca a garantia do devedor",
  () => invoke(issuer, RWA, "clawback", { from: pool, amount: units(SCENARIO.borrowerRwa) }));
const after = await books();
await attempt("devedor toma mais emprestado sem garantia real",
  () => submit(borrower, REQUEST.borrow, USDC, EXTRA_BORROW));

const report = { pool, poolWasm: d.wasm.pool, date: new Date().toISOString(), before, after, steps };
writeFileSync(new URL(`../deployments/drill-${pool.slice(0, 8)}.json`, import.meta.url),
  JSON.stringify(report, null, 2) + "\n");
console.log({ antes: before, depois: after });
