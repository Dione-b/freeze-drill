# Freeze Drill

**Um teste de segurança para pools de empréstimo na Stellar.** Ele responde a uma pergunta: o que acontece com o dinheiro do pool se o emissor congelar ou confiscar o token dado como garantia?

[Read in English](README.md) · [Detalhes técnicos, em inglês](docs/technical.md)

> Protótipo para o hackathon Stellar Hacks: Full Orbit. Não passou por auditoria. As transações acontecem só na testnet, com tokens sem valor.

## O problema

1. Uma pessoa deixa um token como garantia e pega dólares emprestados de um pool.
2. Alguns tokens, como os de títulos e fundos, permitem que o emissor **congele** ou **confisque** saldos.
3. Se o emissor fizer isso com o saldo do pool, a garantia trava ou some. **O pool não percebe e continua emprestando.**

Reproduzimos essa falha na testnet, com o mesmo contrato de pool que a Blend v2 usa na rede principal:

- [O emissor confisca a garantia](https://stellar.expert/explorer/testnet/tx/2047fd65304ee512f5ae74b70aa02dc9b7417ae2dbf223545c812d3141a39af4)
- [O devedor pega mais dinheiro mesmo assim](https://stellar.expert/explorer/testnet/tx/006c04c5a717da23d268f00485bf18ed17aa589a58b3783d2d6b23a11e82da34)

## O que o projeto faz

Ele lê a configuração de um pool, cria uma cópia no seu computador e testa quatro situações. Este é o resultado de um exemplo com US$ 85 mil em garantia e US$ 54,5 mil de dívida:

| Situação | Prejuízo que sobra para o pool |
|---|---|
| Tudo normal | zero |
| O emissor congela a garantia | US$ 54,5 mil |
| O emissor confisca a garantia | US$ 43,9 mil |
| Quem compraria a garantia não tem autorização para recebê-la | US$ 54,5 mil |

O prejuízo cai primeiro no fundo de proteção do pool, chamado de *backstop*.

O relatório do exemplo está [registrado na testnet](https://stellar.expert/explorer/testnet/tx/f15937cd75e75900750d3c8cb371532636c440f225d0c77641549565901c556c), no [contrato deste projeto](https://stellar.expert/explorer/testnet/contract/CCJ5SSGB3SCJVC2BU7ZCZ3OUJ2HCZAEKMXPBRNCS3OIZ4FLH3FWAPZ6N). Ao rodar o exemplo, a página encontra o registro pelo hash do relatório.

**Para quem é:** quem administra um pool e quer saber o risco de um token antes de aceitá-lo como garantia.

## Use pela página

Com Docker:

```bash
docker build -t freeze-drill .
docker run --rm -p 4173:4173 freeze-drill
```

Ou com o [Rust](https://rustup.rs) e o [Node.js](https://nodejs.org) 22.18 ou mais novo:

```bash
cd web
npm start
```

Abra http://localhost:4173 e clique em **Usar um exemplo**, ou cole o endereço de um pool. A página está em português e inglês. A primeira execução demora mais, porque compila o motor.

## Use pelo terminal

O exemplo já vem no repositório:

```bash
cd engine
cargo run -- configs/testnet-rwa.json --asset RWATEST
```

A primeira execução demora mais, porque baixa e compila as dependências. O resultado é um relatório em JSON. Em cada situação, a lista `failures` mostra o que deu errado:

| No relatório | Significa |
|---|---|
| `books_overstate_collateral` | o pool acha que tem mais garantia do que tem |
| `borrow_accepted_after_event` | o pool continuou emprestando depois do problema |
| `liquidator_cannot_exit` | quem comprou a garantia não conseguiu sacá-la por inteiro |
| `bad_debt` | sobrou dívida que ninguém pagou |

### Um pool real

Este passo só lê dados públicos: não envia transações nem pede chaves.

```bash
# 1. Leia o pool
cd reader
npm install
npm run --silent read -- ENDERECO_DO_POOL > ../pool.json

# 2. Rode o teste
cd ../engine
cargo run -- ../pool.json --asset CODIGO_DO_TOKEN
```

- `--c-factor 0.75` testa um token que o pool ainda não aceita como garantia. Aqui, cada US$ 100 em tokens contam como US$ 75. O token já precisa estar cadastrado no pool.
- `--network testnet`, no passo 1, lê um pool da testnet.

## Repita o ataque na testnet

```bash
cd testnet
npm install
rm deployments/testnet.json   # remove os endereços do autor, para você criar os seus
npm run stack                 # instala os contratos
npm run pool                  # cria um pool com um empréstimo
npm run drill                 # congela e confisca a garantia
```

As contas de teste são criadas automaticamente. Cada pool serve para um só ataque, porque o confisco não pode ser desfeito. Para repetir, rode `npm run pool` e `npm run drill`.

## Limites

- O teste usa uma cópia nova do pool, não as posições reais dos usuários.
- Os valores e a queda de preço são hipóteses, não previsões.
- Só funciona com pools da Blend v2 e tokens clássicos da Stellar.
- O token já precisa estar cadastrado no pool.
- O registro prova que um relatório não mudou, não que ele está certo.

## Pastas

| Pasta | Conteúdo |
|---|---|
| `reader/` | lê a configuração de um pool |
| `engine/` | faz a simulação e gera o relatório |
| `web/` | página para usar o teste |
| `registry/` | contrato que registra o hash de cada relatório, para provar que ele não mudou |
| `testnet/` | repete o ataque na testnet e registra relatórios |
| `spike/` | primeiros experimentos |
| `docs/` | detalhes técnicos |

## Testes automáticos

```bash
(cd engine && cargo test && cargo build --release)
(cd registry && cargo test)
(cd reader && npm install)
(cd web && npm install && npm test)   # depende do motor compilado e do leitor instalado
```

Para testar o registro sem publicar nada, use uma rede Stellar local. Você precisa do Docker e da [`stellar-cli`](https://developers.stellar.org/docs/tools/cli) 30 ou mais nova.

```bash
docker run --rm -d -p 127.0.0.1:8000:8000 stellar/quickstart:testing --local --enable rpc,horizon --limits unlimited
(cd registry && stellar contract build)
(cd engine && cargo run -- configs/testnet-rwa.json --asset RWATEST > ../relatorio.json)
cd testnet && STELLAR_NETWORK=local npm run register -- ../relatorio.json
```

Ao reiniciar a rede local, apague `testnet/deployments/local.json`: os contratos anteriores não existem mais.

## Licença

AGPL-3.0, a mesma da Blend v2.
