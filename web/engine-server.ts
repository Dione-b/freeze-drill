// Serviço interno `engine`: recebe a configuração e os argumentos e devolve a saída do motor.
// Não valida o pedido, que já foi validado pela página. Não deve ter rota pública.
import { createServer } from "node:http";
import { EngineRefused, runEngine } from "./run-engine.ts";

export const engine = createServer(async (req, res) => {
  const send = (status: number, body: string) => res.writeHead(status, { "content-type": "application/json" }).end(body);
  try {
    if (req.method !== "POST") return send(404, "{}");
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const { config, args } = JSON.parse(Buffer.concat(chunks).toString()) as { config: string; args: string[] };
    return send(200, await runEngine(config, args));
  } catch (e) {
    if (e instanceof EngineRefused) return send(422, JSON.stringify(e.body));
    console.error(e);
    return send(500, "{}");
  }
});

if (import.meta.main) {
  process.on("SIGTERM", () => process.exit(0));
  engine.listen(Number(process.env.PORT ?? 4174), process.env.HOST ?? "127.0.0.1");
}
