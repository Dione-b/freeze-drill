# Simulado de Congelamento: escopo técnico

Prazo de submissão: 29/12/2026, 17h de Brasília. Notas: produto 30, inovação 25, market fit 25, código 20 (fontes secundárias; confirmar no DoraHacks).

## O produto em uma frase
Antes de aceitar um RWA como garantia, o gestor do pool descobre o que acontece se o emissor congelar ou confiscar esse ativo.

## O que já foi provado
Teste local no código da Blend v2 com um SAC real. Garantia: 200 mil tokens a US$ 0,10. Dívida inicial: 10 mil.

| Cenário | Devedor toma mais 3 mil depois do evento? | Leilão liquida? | Liquidante saca a garantia? |
|---|---|---|---|
| Controle | não testado | sim | **sim**, 167.750 tokens |
| Emissor congela o pool | **sim** | sim, paga 13 mil | **não** (erro 11) |
| Emissor confisca 200 mil do pool | **sim** | sim, paga 13 mil | **não** (erro 10) |
| Liquidante sem autorização | não testado | sim, paga 8,8 mil | **não** (erro 11) |

Após o confisco, a contabilidade do pool registra 235 mil tokens e o saldo real é 35 mil.

Limites do teste: o liquidante aceita o leilão sem checar o ativo. Um liquidante racional não daria lance, e a perda iria para depositantes e backstop. O motor confirmou esse caminho em 24/12 (abaixo).

## O que o motor mostrou (24/12/2026)
Configuração do pool da testnet, com 85 mil dólares de garantia e 54,5 mil de dívida. O liquidante cuidadoso só dá lance quando o que consegue sacar cobre o que paga.

| Cenário | Lance do cuidadoso | Dívida ruim | Quem só depositou o RWA saca |
|---|---|---|---|
| Controle | ledger 200, paga tudo | 0 | tudo |
| Congelamento | ledger 400, paga zero | 54,5 mil | nada |
| Confisco | ledger 361, paga 10,6 mil | 43,9 mil | nada: o liquidante leva o que sobrou |
| Liquidante sem autorização | ledger 400, paga zero | 54,5 mil | tudo |

A dívida ruim passa para o fundo de proteção (backstop). O leilão seguinte, em que o fundo paga, não é simulado. O cenário sem autorização supõe que os liquidantes estão bloqueados.

## Simulado ao vivo na testnet (24/12/2026)
Pool `CBRJXE6R…`, com o mesmo binário (`a41fc53d…`) dos três pools lidos na mainnet. A instalação da Blend é própria, porque ativar um pool na oficial exige cerca de 500 mil BLND.

- Emissor congelou o pool: o devedor ainda tomou mais 1 mil. O depositante não conseguiu sacar (erro 11).
- Emissor confiscou 200 mil tokens: o devedor tomou mais 1 mil. O pool espera ter 235 mil e tem 35 mil.
- Falta fazer ao vivo: liquidação e liquidante sem autorização.

Transações em `testnet/deployments/`.

## O que a mainnet mostrou (24/12/2026, só leitura)
| Pool Blend | Status | Ativos com confisco | Ativos só com congelamento |
|---|---|---|---|
| `CBAKAZUE…` | 0, ativo | nenhum | USDC, EURC |
| `CAJJZSGM…` (Fixed V2) | 3, restrito | nenhum | USDC, EURC |
| `CCCCIQSD…` (YieldBlox V2) | 3, restrito | PYUSD (garantia, fator 0,90) e USDGLO (fator 0) | USDC, EURC, USTRY e CETES |

USTRY e CETES têm a flag de confisco no emissor, mas o saldo deste pool nasceu sem a marca e não pode ser confiscado. Ambos têm fator 0, ou seja, não valem como garantia. O leitor separa flag do emissor e marca do saldo.

Consequência: quase não há exposição a confisco na Blend hoje. O produto vende **teste antes da listagem**, não monitoramento de perda atual. A lista de pools pode estar incompleta, e Templar, XOXNO e outros não foram lidos.

## Escopo do MVP
1. **Leitor de poderes.** Entrada: endereço do pool ou do ativo. Lê flags do emissor, saldo do pool, `c_factor` e status.
2. **Motor de simulação (Rust).** Recria o pool com a configuração lida e roda os quatro cenários. Saída em JSON: buraco contábil, dívida extra possível, saída do liquidante.
3. **Registro on-chain (Soroban, testnet).** Guarda hash do relatório, pool, ativo, versão do motor e autor. Emite evento.
4. **Simulado ao vivo na testnet.** Pool com RWA de teste, congelamento e confisco reais, com hashes que o jurado confere.
5. **Página do relatório.** Veredito por cenário, evidência e ajuste sugerido (`c_factor`, teto de oferta).

**Fora do MVP:** outros protocolos além da Blend, alerta contínuo, fork completo da mainnet, preço de RWA, nota de crédito.

## Ordem de trabalho
| Dia | Entrega | Pronto quando |
|---|---|---|
| 24/12 | Pool de teste ativo na testnet (**feito**) | um empréstimo sobre o RWA de teste confirma |
| 25/12 | Motor com quatro cenários e JSON (**feito em 24/12**, com o leitor de poderes) | roda com a configuração de um pool real |
| 26/12 | Registro on-chain (**pronto em 24/12, testado só em rede local**) | relatório registrado e conferido pelo hash |
| 27/12 | Página do relatório (**pronta em 24/12, roda localmente**) | fluxo completo sem terminal |
| 28/12 | README, testes, CI, vídeo | outra máquina reproduz do zero |
| 29/12 | Submissão pela manhã | folga até as 17h |

Se atrasar, cortar nesta ordem: ajuste sugerido, leitura automática da configuração, página (vira relatório estático). Não cortar o item 4.

## Riscos
- **Liquidação ao vivo.** O leilão da Blend leva cerca de 200 ledgers para oferecer toda a garantia, então precisa ser preparado antes da demonstração.
- **Reset da testnet.** Apagaria pool e transações. `npm run stack`, `pool` e `drill` recriam tudo.
- **Licença.** A Blend v2 é AGPL-3.0. Decidido em 24/12: este repositório é AGPL-3.0.
- **Concorrência.** A candidata a Blend v3 propõe suporte a confisco pelo emissor. O produto mede se esse suporte funciona, então pode testá-la também.
- **Divulgação.** Mostrar o resultado ao gestor antes de publicar relatório com nome de pool real.

## Go-to-market
- **Primeiro usuário:** gestor que avalia listar um RWA (Gami Labs, Upshift, DeFindex, YieldBlox DAO).
- **Oferta inicial:** um relatório gratuito de pré-listagem para um ativo que ele já considera.
- **Receita:** cobrança por relatório ao emissor que quer ser aceito como garantia. Hipótese ainda não validada.
