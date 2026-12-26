[English](README.md) | Português

# Open BoxSpec

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![CI](https://github.com/samuhs/boxspec/actions/workflows/ci.yml/badge.svg)](https://github.com/samuhs/boxspec/actions/workflows/ci.yml)

Desenhe seus sistemas em caixas e setas e entregue a cada agente de desenvolvimento um texto pronto, com tudo o que você já decidiu.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/open-boxspec-dark.png">
  <img src="docs/images/open-boxspec-light.png" alt="Tela do Open BoxSpec com duas APIs ligadas, a lógica de um endpoint em formas e, à direita, os campos do endpoint POST /orders">
</picture>

![Demo do Open BoxSpec: desenhar, exportar, Markdown para o agente](docs/images/demo.gif)

Quem projeta um sistema costuma descrever o desenho várias vezes: uma para cada projeto e outra para testar a integração entre eles. No Open BoxSpec, você registra cada decisão uma vez, no desenho, e gera todos esses textos a partir dele.

## Por que usar: os agentes constroem o que você desenhou

O export `--format agent-compact` fez os agentes de código chegarem a um sistema que passou em todos os testes de aceite na primeira tentativa, sem perguntas de clarificação e sem rodadas de correção, nos três fluxos.

A configuração usou a saída real do exportador (`--format agent-compact`, 622 palavras) para [`examples/orders`](examples/orders): 3 fluxos de agente (superpowers, pstack, AI Hero) x 3 repetições cada = 9 rodadas; modelo Opus 5.6.

| Medida | Resultado |
|---|---|
| Fidelidade | 135/135 testes de aceite HTTP aprovados (15/15 em todas as 9 rodadas), todos na primeira tentativa |
| Perguntas de clarificação | 0 |
| Rodadas de correção | 0 |
| Custo médio por rodada | 101.345 tokens excluindo leituras de cache, 5,0 min |
| Em relação ao export padrão atual | +0,44 testes de aceite [IC 95% +0,11; +0,78] e -1,22 perguntas [-2,44; 0,00] |

Não se afirma economia de tokens em relação a uma descrição em prosa direta. A média é menor, mas com cache quente o intervalo cruza zero (-64.446 tokens [-151.472; +13.425]).

Limitações: um diagrama de exemplo, um modelo, 3 rodadas por fluxo, e a economia de tokens não está estabelecida.

Gere com `node dist/cli/main.js export <file> --format agent-compact`.

Para reproduzir, veja [`experiments/export-vs-prose`](experiments/export-vs-prose). O protocolo está em [`experiments/export-vs-prose/docs/experiment.md`](experiments/export-vs-prose/docs/experiment.md).

## Por que exportar em vez de escrever o prompt?

Em um piloto de 27 rodadas (1 desenho, [`examples/orders`](examples/orders); 3 fluxos do Claude Code: superpowers, pstack, AI Hero; modelo `claude-opus-5-6`; 3 rodadas por célula), os agentes que receberam o export do BoxSpec passaram em média **14,8/15** testes de aceite, contra **9,4/15** com uma descrição curta escrita à mão (**+5,3** testes, IC 95% bootstrap **[+4,7; +5,9]**). A diferença se repetiu nos três fluxos (superpowers 15,0 vs 10,0, pstack 14,7 vs 9,3, AI Hero 14,7 vs 9,0).

Toda rodada com a descrição curta criou pedidos sem exigir autenticação JWT. A descrição curta não mencionava autenticação.

Uma especificação em prosa escrita à mão com exatamente a mesma informação (737 palavras, conferida contra um checklist de 23 itens) chegou a **14,6/15**, então o ganho vem da informação completa. O valor do BoxSpec é produzir essa especificação completa a partir do desenho, sem escrevê-la à mão.

| Fluxo | A descrição curta | B prosa com a mesma informação | C export do BoxSpec |
|---|---|---|---|
| superpowers | 10,0 ± 1,0 | 14,3 ± 0,6 | 15,0 ± 0 |
| pstack | 9,3 ± 0,6 | 14,7 ± 0,6 | 14,7 ± 0,6 |
| AI Hero | 9,0 ± 1,0 | 14,7 ± 0,6 | 14,7 ± 0,6 |

Os valores são testes de aceite aprovados, média ± dp, de 15.

Um protótipo feito à mão de um export revisado chegou a **15/15** nas 9 rodadas (135/135 testes), com zero perguntas de clarificação. Contra a prosa com a mesma informação, a fidelidade foi **+0,44** testes (IC 95% **[+0,11; +0,78]**; prosa B 14,56/15 com 1,22 perguntas por rodada). Contra o export atual, as perguntas caíram **−1,89** (IC **[−3,33; −0,56]**). Isto é um protótipo; a mudança no exportador está proposta. O custo em tokens não foi menor: C2−B **−5,7 mil** tokens, IC **[−84,6 mil; +65,3 mil]**; na análise post hoc sem o outlier de B, C2 custa mais.

Para reproduzir o piloto, veja [`experiments/export-vs-prose/README.md`](experiments/export-vs-prose/README.md).

## Funciona com o fluxo do seu agente

O export é Markdown simples, feito para ser entregue a agentes. O Open BoxSpec foi pensado para ser usado junto com [superpowers](https://github.com/obra/superpowers), [AI Hero](https://github.com/mattpocock/skills) e pstack. Ele não traz plugins nem integrações oficiais com esses projetos. Você copia ou exporta o Markdown e entrega ao agente no fluxo que já usa.

## O que o agente recebe

Este é um trecho do texto gerado para a `orders-api` da imagem:

```markdown
# orders-api
> Everything below is decided. Ask only about "Open decisions".

Status: build | Project: Loja | Kind: api | Stack: FastAPI | Repo: orders-api

## Build
### POST /orders
- Protocol: HTTP
- Input:
  - sku (string, required)
  - quantity (integer, required): mínimo 1
  - coupon (string, optional)
- Output: order_id (string, required)
- Logic:
  1. consulta o estoque do sku
  2. tem estoque?
     - sim:
       1. calcula o total, com o cupom, e grava o pedido
     - não:
       1. responde 409

## Open decisions
- orders-api GET /orders/{order_id}: error responses not defined
```

O que falta decidir aparece em `Open decisions`, para o agente perguntar só sobre isso. Veja o [export completo do exemplo](examples/orders/export).

| Arquivo | Para quem |
|---|---|
| `systems/<system>.md` | O agente que vai construir ou alterar aquele system |
| `integration.md` | Quem vai testar a integração, com os casos a verificar |
| `overview.md` | Quem precisa da visão geral |

## Começar

Você precisa do [Node.js](https://nodejs.org) 22 ou mais novo. O projeto ainda não está no npm, então rode a partir do código:

```sh
git clone https://github.com/samuhs/boxspec.git
cd boxspec
npm ci
npm run build
node dist/cli/main.js open examples/orders/orders.boxspec.json
```

O navegador abre com o exemplo. Se não abrir, use o endereço que aparece no terminal. `Ctrl+C` encerra.

Para começar um desenho seu, passe o caminho de um arquivo novo, em uma pasta que já exista. Use uma pasta para cada desenho, porque o export fica em `export/`, ao lado do arquivo:

```sh
node dist/cli/main.js open ../meu-projeto/projeto.boxspec.json
```

## Desenhar

- **Arraste as formas** da paleta: API, worker, DAG, front, agente, banco, fila, endpoint e outras. Ligue duas caixas arrastando o ponto da borda de uma até a outra.
- **Ou digite**, no campo embaixo do desenho:

  ```text
  orders-api: Python, FastAPI        cria o system
  POST /orders                       cria o endpoint no system selecionado
  in: sku string*, coupon string?    define a entrada: * é obrigatório, ? é opcional
  step valida estoque                acrescenta um passo à lógica
  -> stock-api GET /stock/{sku}      liga a outra caixa que já existe
  ```

- **Detalhe a lógica** com retângulos, círculos, triângulos e losangos ligados a um endpoint.
- **Separe os projetos** com molduras: o que está dentro ganha o nome do projeto no texto.
- **Escolha cores e linhas**, que ficam só no desenho e não vão para o agente.
- **Copie** cada texto em `Copy` ou grave todos os arquivos em `Export`.

A tela salva sozinha e permite desfazer. Se o arquivo mudar por fora, ela não sobrescreve essa mudança. Todos os atalhos estão em `Help`.

## Comandos

| Comando | O que faz |
|---|---|
| `open <arquivo>` | Abre o desenho no navegador. Se o arquivo não existir, cria um vazio |
| `validate <arquivo>` | Confere o arquivo e lista as decisões em aberto |
| `export <arquivo>` | Grava os textos em `export/`, ao lado do arquivo |

Rode cada um com `node dist/cli/main.js`, na pasta do repositório.

## Usar com agentes

O desenho é um arquivo JSON, `*.boxspec.json`, que um agente também pode escrever ou atualizar. Peça que ele leia o [guia do formato](docs/guia-do-formato.md) antes e rode `validate` depois de editar. O [JSON Schema](schema/boxspec.schema.json) ajuda editores a completar os campos.

## Privacidade

O Open BoxSpec roda no seu computador. O servidor só aceita conexões de `127.0.0.1`, e a página não busca nada na internet.

## Situação

O projeto está em desenvolvimento, e o formato ainda pode mudar. A versão neste repositório é `0.1.0`. A tela foi testada no Chromium; faltam testes no Safari, no Firefox e em telas de toque. O próximo passo planejado é um servidor MCP, para agentes lerem e editarem o desenho diretamente. Veja o [ROADMAP.md](ROADMAP.md).

## Desenvolver

```sh
npx playwright install chromium   # uma vez, para os testes da tela
npm run typecheck
npm test
```

- `src/core`: formato, validação, edição e geração dos textos, sem acesso a disco, rede ou tela
- `src/cli`: comandos do terminal
- `src/server`: servidor local que abre e grava o desenho
- `src/canvas`: a tela, em React

Os termos do projeto estão no [glossário](GLOSSARY.md), e as decisões de arquitetura, em [`docs/adr`](docs/adr). Se mudar o formato, rode `npm run schema` para atualizar o JSON Schema. A configuração completa está em [CONTRIBUTING.md](CONTRIBUTING.md).

## Licença

[Apache 2.0](LICENSE)
