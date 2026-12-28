[English](README.md) | Português

# Open BoxSpec

[![License](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![CI](https://github.com/samuhs/boxspec/actions/workflows/ci.yml/badge.svg)](https://github.com/samuhs/boxspec/actions/workflows/ci.yml)

Desenhe seus sistemas em caixas e setas e entregue a cada agente de código uma especificação pronta, com tudo o que você já decidiu.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/open-boxspec-dark.png">
  <img src="docs/images/open-boxspec-light.png" alt="Tela do Open BoxSpec com Generic no topo da paleta Shapes, duas APIs ligadas, a lógica de um endpoint em formas, uma tabela events com origem warehouse e bigquery: shop.analytics.events e, à direita, os campos do diagram">
</picture>

![Demo do Open BoxSpec: Generic no topo da paleta, um retângulo arrastado, painéis laterais alargados, uma tabela com colunas PK e FK e origem warehouse no BigQuery, um diagrama de experimento e o desenho de pedidos](docs/images/demo.gif)

Registre cada decisão uma vez, no desenho. O Open BoxSpec grava o Markdown de que o agente precisa: o que construir, o que ainda está em aberto e como as partes se ligam.

## Por que Open BoxSpec

- **Decida uma vez.** Um desenho gera todas as especificações.
- **Os agentes acertam na primeira vez:** 135/135 testes de aceite, 0 perguntas, 0 rodadas de correção.
- **Primeira entrega mais fiel nos docs de experimento,** com menos idas e vindas.

Nos nossos experimentos ([#87](experiments/experiment-diagram-vs-prose/results.md)):

| Métrica | Prosa | Export do BoxSpec |
|---|---|---|
| Fidelidade da primeira entrega | 0,690 | 0,971 |
| Correções necessárias | 12,89 | 1,22 |
| Tokens (excl. leituras de cache) | 21.931 | 15.525 (-29%) |
| Tempo de parede | 44,7 s | 27,9 s (-38%) |

Essas rodadas usaram cenários sintéticos ou um diagrama de exemplo, e as amostras são pequenas. O resultado 135/135 vem do C3, o export publicado de `--format agent-compact`, e do C2, um protótipo escrito à mão desse formato. No #87 o export ficou acima nos 9 pares, e os quatro intervalos de confiança de 95% excluem zero. Não se afirma economia de tokens para diagramas de sistema: com cache quente, o intervalo cruza zero. Estudos completos e limitações: [diagrama de experimento versus prosa](experiments/experiment-diagram-vs-prose/), [C3](experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md), [C2](experiments/export-vs-prose/README.md#experiment-2-revised-export-prototype-c2), [piloto de diagrama de sistema](experiments/export-vs-prose/README.md), [custo com cache quente](experiments/export-vs-prose/exp4_warm_cache/RESULTS.md).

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

Depois exporte uma especificação para o agente:

```sh
node dist/cli/main.js export examples/orders/orders.boxspec.json --format agent-compact
```

Veja o [export de pedidos](examples/orders/export) e o [guia de uso](docs/usage.pt-BR.md).

## O que você pode desenhar

- **Caixas de arquitetura.** Generic vem primeiro na paleta (retângulo, círculo, triângulo, losango, projeto). Depois systems (API, worker, DAG, frontend, agent), dados, ML / MLOps e itens dentro de um system (endpoint, tool, component).
- **Caixas de dados.** Banco, fila e tabela. A tabela tem colunas; `owner` e `source` são opcionais.
- **Caixas de ML / MLOps.** Dataset / feature store, registro de modelos, vector store, modelo, treino, avaliação, monitoramento, LLM e prompt.
- **Diagramas de experimento.** Hipótese, premissas, dados, baseline, variante, métrica, protocolo, critério de decisão e resultado. O export grava o doc `to-doc` e o arquivo `experiment-pipeline` do mad-science. Veja o [guia do diagrama de experimento](docs/guides/experiment-diagram.md).
- **Painéis redimensionáveis.** Arraste a borda interna da paleta Shapes ou do painel de propriedades.
- **Desenhado por um agente.** Com o servidor MCP (`boxspec mcp`), o Claude Code ou outro agente lê um projeto que já existe e o desenha enquanto você acompanha. [Como registrar](docs/usage.pt-BR.md#pelo-mcp).
- **Uma skill para o agente.** [`.claude/skills/boxspec`](.claude/skills/boxspec/SKILL.md) ensina que caixa usar, como organizar as setas e uma cor para cada projeto. [Como instalar](docs/usage.pt-BR.md#a-skill).
- **Exportar e validar.** O export padrão grava `overview.md`, `systems/<system>.md` e `integration.md`. `--format agent-compact` grava um arquivo para o agente. `validate` confere o arquivo e lista as open decisions.

Desenhar, digitar, tabelas, comandos e o que o agente recebe: [docs/usage.pt-BR.md](docs/usage.pt-BR.md). Campos e JSON: [guia do formato](docs/guia-do-formato.md) e [JSON Schema](schema/boxspec.schema.json).

## Funciona com

O export é Markdown simples. O Open BoxSpec foi pensado para ser usado junto com [superpowers](https://github.com/obra/superpowers), [AI Hero](https://github.com/mattpocock/skills) e pstack. Ele não traz plugins nem integrações oficiais com esses projetos. Copie ou exporte o Markdown e entregue ao agente no fluxo que você já usa.

## Documentação

- [Uso](docs/usage.pt-BR.md)
- [Guia do formato](docs/guia-do-formato.md)
- [Diagramas de experimento](docs/guides/experiment-diagram.md)
- [Glossário](GLOSSARY.md)

## Roadmap

Veja o [ROADMAP.md](ROADMAP.md). O projeto está em desenvolvimento, e o formato ainda pode mudar.

## Contribuir

Veja o [CONTRIBUTING.md](CONTRIBUTING.md).

## Licença

[Apache-2.0](LICENSE)
