# Simulado de Congelamento

Mostra o que acontece com um pool de crédito na Stellar quando o emissor congela ou confisca o ativo dado como garantia.

> Em construção para o Stellar Hacks: Full Orbit. Só testnet, sem auditoria.

## Rodar o simulado na testnet

Requer Node 22.18 ou mais novo. As contas são criadas e financiadas sozinhas, em `testnet/.keys/`.

```bash
cd testnet
npm install
npm run stack   # publica a Blend v2 de teste; pula se já existir em deployments/
npm run pool    # cria um pool ativo com um empréstimo sobre o RWA
npm run drill   # congela, descongela e confisca a garantia
```

O repositório já traz a instalação do autor em `testnet/deployments/testnet.json`. Para criar a sua, apague esse arquivo antes do `npm run stack`: sem as chaves do autor, os contratos dele não aceitam seus comandos.

## Testar um pool antes de listar um ativo

Requer também Rust. O leitor só consulta a rede; o motor roda na sua máquina e leva menos de um segundo.

```bash
cd reader && npm install
npm run --silent read -- <endereço do pool> > ../pool.json      # --network testnet para a testnet
cd ../engine
cargo run --release -- ../pool.json --asset CETES --c-factor 0.75 > ../relatorio.json
```

Sem a rede, use a configuração que já vem no repositório: `cargo run -- configs/testnet-rwa.json --asset RWATEST`.

O motor usa o contrato de pool que roda na mainnet (`a41fc53d…`) e compara quatro cenários: controle, congelamento, confisco e liquidante sem autorização. A mesma entrada gera sempre o mesmo arquivo. Os limites do teste vêm no próprio relatório, em `limits`.

Testes: `cargo test` em `engine/`; `npm run typecheck` em `reader/` e `testnet/`.

## Pastas

- `reader/`: lê a configuração de um pool e os poderes de cada emissor
- `engine/`: motor de simulação e relatório em JSON

- `testnet/`: instalação, criação de pool e simulado ao vivo
- `spike/`: os mesmos cenários em teste local, sobre o código da Blend v2
- `docs/`: escopo técnico

## Licença

AGPL-3.0. A Blend v2, da qual o `spike/` deriva, usa a mesma licença.
