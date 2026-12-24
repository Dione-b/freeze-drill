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

## Pastas

- `testnet/`: instalação, criação de pool e simulado ao vivo
- `spike/`: os mesmos cenários em teste local, sobre o código da Blend v2
- `docs/`: escopo técnico

## Licença

AGPL-3.0. A Blend v2, da qual o `spike/` deriva, usa a mesma licença.
