// Executa o binário do motor. Usado pela página (no mesmo contêiner) e pelo serviço `engine`.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const ENGINE = fileURLToPath(new URL("../engine/target/release/simulado", import.meta.url));

/** O motor recusou o pedido. O corpo é o JSON que ele escreveu, com o código da recusa. */
export class EngineRefused extends Error {
  readonly body: { code: string; [value: string]: unknown };
  constructor(body: EngineRefused["body"]) { super(body.code); this.body = body; }
}

export async function runEngine(config: string, args: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "simulado-"));
  try {
    const file = join(dir, "pool.json");
    await writeFile(file, config);
    const { stdout } = await promisify(execFile)(ENGINE, [file, ...args], { timeout: 30_000 });
    return stdout;
  } catch (e) {
    const refusal = String((e as { stderr?: string }).stderr ?? "").match(/^\{"code":.+\}$/m)?.[0];
    if (refusal) throw new EngineRefused(JSON.parse(refusal) as EngineRefused["body"]);
    throw e;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
