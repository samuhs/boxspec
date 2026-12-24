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

O projeto está em desenvolvimento, e o formato ainda pode mudar. A versão neste repositório é `0.0.0`. A tela foi testada no Chromium; faltam testes no Safari, no Firefox e em telas de toque. O próximo passo planejado é um servidor MCP, para agentes lerem e editarem o desenho diretamente. Veja o [ROADMAP.md](ROADMAP.md).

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
