// Serve a página e liga o leitor ao motor. Não guarda chaves nem envia transações.
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { type IncomingMessage, createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { connect } from "../reader/src/network.ts";
import { readPool } from "../reader/src/pool.ts";
import { findRecord } from "../reader/src/registry.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const ENGINE = here("../engine/target/release/simulado");
const FILES: Record<string, [string, string]> = {
  "/": ["public/index.html", "text/html"],
  "/app.js": ["public/app.js", "text/javascript"],
  "/text.js": ["public/text.js", "text/javascript"],
  "/style.css": ["public/style.css", "text/css"],
};
const CACHE_MS = 10 * 60_000;
const MAX_CACHED = 50;
const MAX_BODY = 4_096;

/** Erro que o usuário pode corrigir. */
class BadRequest extends Error {}

// A simulação usa exatamente a configuração que a pessoa viu na tela.
const configs = new Map<string, { json: string; expires: number }>();
function remember(network: string, pool: string, json: string): void {
  if (configs.size >= MAX_CACHED) configs.delete(configs.keys().next().value!);
  configs.set(`${network}:${pool}`, { json, expires: Date.now() + CACHE_MS });
}

function poolId(network: unknown, pool: unknown): { network: "mainnet" | "testnet"; pool: string } {
  if (network !== "mainnet" && network !== "testnet") throw new BadRequest("rede inválida");
  if (typeof pool !== "string" || !/^C[A-Z2-7]{55}$/.test(pool)) throw new BadRequest("endereço de pool inválido");
  return { network, pool };
}

async function config(network: "mainnet" | "testnet", pool: string): Promise<string> {
  const cached = configs.get(`${network}:${pool}`);
  if (cached && cached.expires > Date.now()) return cached.json;
  const json = await readPool(connect(network), pool).catch((e) => {
    console.error(e);
    throw new BadRequest("não foi possível ler este endereço como um pool Blend v2");
  });
  remember(network, pool, json);
  return json;
}

async function example(): Promise<string> {
  const json = await readFile(here("../engine/configs/testnet-rwa.json"), "utf8");
  const { network, pool } = JSON.parse(json) as { network: string; pool: string };
  remember(network, pool, json);
  return json;
}

async function simulate(body: Record<string, unknown>): Promise<string> {
  const { network, pool } = poolId(body.network, body.pool);
  const { asset, debt, sizeUsd, cFactor } = body;
  if (![asset, debt].every((id) => typeof id === "string" && /^C[A-Z2-7]{55}$/.test(id))) throw new BadRequest("ativo inválido");
  if (!Number.isInteger(sizeUsd) || (sizeUsd as number) < 100 || (sizeUsd as number) > 1e9) throw new BadRequest("valor inválido");
  if (typeof cFactor !== "number" || !(cFactor > 0 && cFactor <= 1)) throw new BadRequest("fator inválido");
  const json = await config(network, pool);
  const dir = await mkdtemp(join(tmpdir(), "simulado-"));
  try {
    const file = join(dir, "pool.json");
    await writeFile(file, json);
    const { stdout } = await promisify(execFile)(ENGINE, [
      file, "--asset", asset as string, "--debt", debt as string,
      "--size-usd", String(sizeUsd), "--c-factor", String(cFactor),
    ], { timeout: 30_000 });
    return stdout;
  } catch (e) {
    const message = String((e as { stderr?: string }).stderr ?? "").match(/^erro: (.+)$/m)?.[1];
    if (message) throw new BadRequest(message);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Procura o hash no contrato publicado pelo autor deste repositório. */
async function record(hash: string | null): Promise<string> {
  if (!hash || !/^[0-9a-f]{64}$/.test(hash)) throw new BadRequest("hash inválido");
  const { contracts, registryAuthor } = JSON.parse(
    await readFile(here("../testnet/deployments/testnet.json"), "utf8"),
  ) as { contracts: Record<string, string>; registryAuthor?: string };
  if (!contracts.registry || !registryAuthor) return JSON.stringify({ available: false });
  const found = await findRecord(connect("testnet"), contracts.registry, registryAuthor, hash);
  return JSON.stringify({ available: true, registry: contracts.registry, author: registryAuthor, record: found });
}

async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > MAX_BODY) throw new BadRequest("pedido grande demais");
  }
  try {
    const body: unknown = JSON.parse(text);
    if (typeof body === "object" && body !== null) return body as Record<string, unknown>;
  } catch { /* cai no erro abaixo */ }
  throw new BadRequest("JSON inválido");
}

async function route(req: IncomingMessage, url: URL): Promise<string | null> {
  const q = url.searchParams;
  switch (`${req.method} ${url.pathname}`) {
    case "GET /api/example": return example();
    case "GET /api/pool": {
      const { network, pool } = poolId(q.get("network"), q.get("pool"));
      return config(network, pool);
    }
    case "GET /api/record": return record(q.get("hash"));
    case "POST /api/simulate": return simulate(await readBody(req));
    default: return null;
  }
}

export const app = createServer(async (req, res) => {
  const send = (status: number, type: string, body: string | Buffer) => res.writeHead(status, {
    "content-type": `${type}; charset=utf-8`, "cache-control": "no-store",
    "content-security-policy": "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
    "x-content-type-options": "nosniff",
  }).end(body);
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const file = req.method === "GET" ? FILES[url.pathname] : undefined;
    if (file) return send(200, file[1], await readFile(here(file[0])));
    const json = await route(req, url);
    return json === null ? send(404, "text/plain", "não encontrado") : send(200, "application/json", json);
  } catch (e) {
    if (e instanceof BadRequest) return send(400, "application/json", JSON.stringify({ error: e.message }));
    console.error(e);
    return send(500, "application/json", JSON.stringify({ error: "falha interna; veja o terminal do servidor" }));
  }
});

if (import.meta.main) {
  const port = Number(process.env.PORT ?? 4173);
  const host = process.env.HOST ?? "127.0.0.1";
  app.listen(port, host, () => console.log(`abra http://localhost:${port}`));
}
