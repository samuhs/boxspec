[English](usage.md) | Português

# Usar o Open BoxSpec

Este guia guarda os detalhes de desenho, comandos e export que antes estavam no README. As regras de formato, campo a campo, estão no [guia do formato](guia-do-formato.md). Os desenhos de experimento estão no [guia do diagrama de experimento](guides/experiment-diagram.md).

Quem projeta um sistema costuma descrever o desenho várias vezes: uma para cada projeto e outra para testar a integração entre eles. No Open BoxSpec, você registra cada decisão uma vez, no desenho, e gera todos esses textos a partir dele.

## O que o agente recebe

Este é um trecho do texto gerado para a `orders-api` da imagem do README:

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

O que falta decidir aparece em `Open decisions`, para o agente perguntar só sobre isso. Veja o [export completo do exemplo](../examples/orders/export).

| Arquivo | Para quem |
|---|---|
| `systems/<system>.md` | O agente que vai construir ou alterar aquele system |
| `integration.md` | Quem vai testar a integração, com os casos a verificar |
| `overview.md` | Quem precisa da visão geral |

`--format agent-compact` grava um único `export/agent-compact.md` para um agente. Gere com `node dist/cli/main.js export <file> --format agent-compact`.

Um desenho de experimento (`diagramKind: "experiment"`) grava `to-doc.md` e `experiment-pipeline.md`.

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

- **Arraste as formas** da paleta. Nos desenhos de arquitetura e de experimento, **Generic** é o primeiro grupo: retângulo, círculo, triângulo, losango e projeto. Um desenho de arquitetura segue com systems, dados (banco, fila e tabela), ML / MLOps e os itens que ficam dentro de um system. Um desenho de experimento lista as caixas de experimento depois de Generic. Ligue duas caixas arrastando o ponto da borda de uma até a outra.
- **Alargue um painel lateral** arrastando a borda interna: a paleta Shapes, à esquerda, ou o painel de propriedades, à direita. A largura padrão é a mínima. Cada painel vai até metade da tela, e o desenho fica com cerca de 360px. A largura fica em `localStorage` e volta na próxima vez que a página abre. Um duplo clique no puxador devolve aquele painel à largura mínima. Com o puxador em foco, as setas mudam a largura em 16px, ou em 64px com Shift.
- **Ou digite**, no campo embaixo do desenho:

  ```text
  orders-api: Python, FastAPI        cria o system
  POST /orders                       cria o endpoint no system selecionado
  in: sku string*, coupon string?    define a entrada: * é obrigatório, ? é opcional
  step valida estoque                acrescenta um passo à lógica
  -> stock-api GET /stock/{sku}      liga a outra caixa que já existe
  ```

- **Detalhe a lógica** com retângulos, círculos, triângulos e losangos ligados a um endpoint.
- **Descreva uma tabela** com um nome e colunas. Cada coluna tem um nome e pode ter um tipo e uma chave (`PK`, `FK` ou `none`). A tabela não precisa pertencer a um banco: `owner` é opcional e, quando existe, é o `id` de uma caixa de dados. `source` é opcional: `{ "kind": "database" | "datalake" | "warehouse" | "other", "location"? }`, por exemplo warehouse e `bigquery: shop.analytics.events`. Um `source` em texto simples é lido como kind `other`. Uma tabela sem `owner` e sem `source` é válida; `validate` lista `owner or source not defined` como open decision. Table é uma caixa de arquitetura.

  ```json
  {
    "formatVersion": 1,
    "name": "Shop tables",
    "elements": [
      {
        "id": "events",
        "type": "table",
        "name": "events",
        "columns": [
          { "name": "event_id", "type": "string", "key": "PK" },
          { "name": "order_id", "type": "string", "key": "FK" }
        ],
        "source": { "kind": "warehouse", "location": "bigquery: shop.analytics.events" }
      }
    ]
  }
  ```

  Um desenho mais completo está em [`examples/tables`](../examples/tables).
- **Separe os projetos** com molduras: o que está dentro ganha o nome do projeto no texto.
- **Escolha cores e linhas**, que ficam só no desenho e não vão para o agente.
- **Escolha o caminho das setas** em `View`, ou em `Line shape` nos campos do diagram: `Curved`, o padrão; `Elbow`, em trechos horizontais e verticais que desviam das caixas; ou `Straight`, reta de ponta a ponta, também sobre caixas. Com muitas caixas, `Elbow` é o mais fácil de ler. Uma seta pode ter o seu, em `More styles`, `Line shape`. As setas entre dois itens do mesmo system passam sempre ao lado deles.
- **Organize o desenho** em `View`, `Arrange`: a tela põe todas as caixas perto do que elas ligam, em um formato próximo ao da janela. Ela nunca faz isso sozinha com o que você posicionou, e `Undo` devolve as suas posições.
- **Continue outro projeto** em `Import`: escolha um `.boxspec.json` na lista de recentes ou nas suas pastas. O projeto atual é salvo antes, e o escolhido é editado no próprio arquivo. A pasta `export/` não pode ser importada, porque não guarda o desenho. Os últimos caminhos ficam em `~/.boxspec/recent.json`.
- **Copie** cada texto em `Copy` ou grave todos os arquivos em `Export`.

A tela salva sozinha e permite desfazer. Se outro programa mudar o arquivo, como um agente, a tela mostra a mudança em cerca de um segundo, e `Undo` também a desfaz. Se os dois mexerem na mesma coisa, nada é sobrescrito, e ela avisa. Todos os atalhos estão em `Help`.

## Comandos

| Comando | O que faz |
|---|---|
| `open <arquivo>` | Abre o desenho no navegador. Se o arquivo não existir, cria um vazio |
| `validate <arquivo>` | Confere o arquivo e lista as decisões em aberto |
| `export <arquivo>` | Grava os textos em `export/`, ao lado do arquivo |
| `export <arquivo> --format agent-compact` | Grava um `agent-compact.md` para o agente |
| `mcp` | Serve os desenhos da pasta atual a um agente, pelo Model Context Protocol. Quem o inicia é o programa do agente |

Rode cada um com `node dist/cli/main.js`, na pasta do repositório.

## Usar com agentes

### Pelo MCP

Um agente pode ler um projeto que já existe e desenhá-lo enquanto você acompanha. Registre o servidor uma vez, com o caminho completo deste repositório, depois de `npm run build`. No Claude Code:

```sh
claude mcp add --scope user boxspec -- node /caminho/do/boxspec/dist/cli/main.js mcp
```

Depois abra o agente na pasta do projeto e peça, por exemplo: "Leia este projeto e monte o desenho dele no boxspec, para eu estudar".

- **Onde fica:** o desenho vai para `boxspec/<nome>.boxspec.json`, nesse projeto, e a tela abre no navegador.
- **O que entra:** systems, endpoints, bancos, filas e relations, com o status `existing` e uma nota que diz de qual arquivo cada um veio. Peça a lógica de um endpoint quando quiser.
- **O que não for certo:** o agente é instruído a escrever como pergunta, que aparece em `Open decisions`. Confira no código o que for importante para você.
- **Juntos:** você pode editar na tela enquanto o agente desenha. `Undo` também desfaz o que ele fez.
- **Limites:** as ferramentas do agente só abrem arquivos `.boxspec.json` da pasta em que o agente foi iniciado, e só gravam neles e no `export/` ao lado. Quem lê o código é o agente, não este servidor.
- **Depois:** a tela que o agente abriu funciona enquanto a sessão dele durar. Mais tarde, use `open <arquivo>`.

#### A skill

O MCP funciona sozinho. A skill em [`.claude/skills/boxspec`](../.claude/skills/boxspec/SKILL.md) ensina também o agente a desenhar bem: que caixa usar, como manter as setas organizadas, uma cor para cada projeto, e a visão geral antes da lógica. Quem abre o Claude Code neste repositório já a tem. Para outro projeto, copie a pasta para ele, a partir da raiz deste repositório:

```sh
mkdir -p /caminho/do/projeto/.claude/skills
cp -R .claude/skills/boxspec /caminho/do/projeto/.claude/skills/
```

Para tê-la em todos os projetos do seu computador, copie para `~/.claude/skills/`. Depois, abra uma sessão nova e digite `/boxspec` antes do pedido, como em "/boxspec leia este projeto e monte o desenho dele". Para atualizá-la, copie outra vez.

### Pelo arquivo

O desenho é um arquivo JSON, `*.boxspec.json`, que um agente também pode escrever ou atualizar. Peça que ele leia o [guia do formato](guia-do-formato.md) antes e rode `validate` depois de editar. O [JSON Schema](../schema/boxspec.schema.json) ajuda editores a completar os campos.

## Privacidade

O Open BoxSpec roda no seu computador. O servidor só aceita conexões de `127.0.0.1`, e a página não busca nada na internet. Com o MCP, o que o agente lê de um desenho vai para o serviço que ele usa.

## Situação

O projeto está em desenvolvimento, e o formato ainda pode mudar. A versão neste repositório é `0.5.0`. A tela foi testada no Chromium; faltam testes no Safari, no Firefox e em telas de toque. Veja o [ROADMAP.md](../ROADMAP.md).

## Desenvolver

```sh
npx playwright install chromium   # uma vez, para os testes da tela
npm run typecheck
npm test
```

- `src/core`: formato, validação, edição e geração dos textos, sem acesso a disco, rede ou tela
- `src/cli`: comandos do terminal
- `src/server`: servidor local que abre e grava o desenho
- `src/mcp`: as ferramentas para agentes
- `src/canvas`: a tela, em React

Os termos do projeto estão no [glossário](../GLOSSARY.md), e as decisões de arquitetura, em [`docs/adr`](adr). Se mudar o formato, rode `npm run schema` para atualizar o JSON Schema. A configuração completa está em [CONTRIBUTING.md](../CONTRIBUTING.md).

## Resultados medidos

O README resume os estudos. Os registros completos ficam nas pastas dos experimentos:

- Diagrama de experimento versus prosa (#87): [`experiments/experiment-diagram-vs-prose/results.md`](../experiments/experiment-diagram-vs-prose/results.md)
- Piloto de diagrama de sistema, C2 e C3: [`experiments/export-vs-prose/README.md`](../experiments/export-vs-prose/README.md)
- Export `agent-compact` publicado no C3: [`experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md`](../experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md)
- Custo com cache quente: [`experiments/export-vs-prose/exp4_warm_cache/RESULTS.md`](../experiments/export-vs-prose/exp4_warm_cache/RESULTS.md)

O texto anterior do README sobre esses estudos fica abaixo, para as tabelas e limitações publicadas continuarem no repositório.

### Diagrama de sistema: por que o export foi testado

O export v2 publicado (`--format agent-compact`) fez os agentes de código chegarem a um sistema que passou em todos os testes de aceite na primeira tentativa, sem perguntas de clarificação e sem rodadas de correção, nos três fluxos.

Em um piloto de 27 rodadas (1 desenho, [`examples/orders`](../examples/orders); 3 fluxos do Claude Code: superpowers, pstack, AI Hero; modelo `claude-opus-5-6`; 3 rodadas por célula), os agentes que receberam o export do BoxSpec passaram em média **14,8/15** testes de aceite, contra **9,4/15** com uma descrição curta escrita à mão (**+5,3** testes, IC 95% bootstrap **[+4,7; +5,9]**). A diferença se repetiu nos três fluxos (superpowers 15,0 vs 10,0, pstack 14,7 vs 9,3, AI Hero 14,7 vs 9,0).

Toda rodada com a descrição curta criou pedidos sem exigir autenticação JWT. A descrição curta não mencionava autenticação.

Uma especificação em prosa escrita à mão com exatamente a mesma informação (737 palavras, conferida contra um checklist de 23 itens) chegou a **14,6/15**, então o ganho vem da informação completa. O valor do BoxSpec é produzir essa especificação completa a partir do desenho, sem escrevê-la à mão.

| Fluxo | A descrição curta | B prosa com a mesma informação | C export do BoxSpec |
|---|---|---|---|
| superpowers | 10,0 ± 1,0 | 14,3 ± 0,6 | 15,0 ± 0 |
| pstack | 9,3 ± 0,6 | 14,7 ± 0,6 | 14,7 ± 0,6 |
| AI Hero | 9,0 ± 1,0 | 14,7 ± 0,6 | 14,7 ± 0,6 |

Os valores são testes de aceite aprovados, média ± dp, de 15.

O export v2 publicado (`--format agent-compact`) usou a saída real do exportador (622 palavras) para [`examples/orders`](../examples/orders): 3 fluxos de agente (superpowers, pstack, AI Hero) x 3 repetições cada = 9 rodadas; modelo Opus 5.6. Resultados C3: [`experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md`](../experiments/export-vs-prose/exp5_c3_real_exporter/RESULTS.md).

| Medida | Resultado |
|---|---|
| Fidelidade | 135/135 testes de aceite HTTP aprovados (15/15 em todas as 9 rodadas), todos na primeira tentativa |
| Perguntas de clarificação | 0 |
| Rodadas de correção | 0 |
| Custo médio por rodada | 101.345 tokens excluindo leituras de cache, 5,0 min |
| Em relação ao export padrão atual | +0,44 testes de aceite [IC 95% +0,11; +0,78] e -1,22 perguntas [-2,44; 0,00] |

Não se afirma economia de tokens em relação a uma descrição em prosa direta. A média é menor, mas com cache quente o intervalo cruza zero (-64.446 tokens [-151.472; +13.425]). Veja [`experiments/export-vs-prose/exp4_warm_cache/RESULTS.md`](../experiments/export-vs-prose/exp4_warm_cache/RESULTS.md).

Limitações: um diagrama de exemplo, um modelo, 3 rodadas por fluxo, e a economia de tokens não está estabelecida. Os agregados publicados podem ser conferidos, mas a análise não pode ser recalculada a partir do repositório porque os logs brutos das rodadas não estão publicados.

Para reproduzir, veja [`experiments/export-vs-prose/README.md`](../experiments/export-vs-prose/README.md).

### Diagrama de experimento: export versus prosa

A Parte 2 adiciona um desenho de experimentos (`diagramKind: "experiment"`) e um export que grava o doc `to-doc` e o arquivo `experiment-pipeline` do mad-science. Um teste de premissa pré-registrado (#87, [PR #101](https://github.com/samuhs/boxspec/pull/101)) comparou esse export com uma descrição em prosa. O [protocolo](../experiments/experiment-diagram-vs-prose/protocol.md) foi commitado antes da primeira execução e não mudou depois.

O desenho foi 3 cenários sintéticos x 2 condições x 3 repetições = 18 execuções, com o modelo `claude-opus-5-6`. Em cada execução, o agente produziu o doc `to-doc` e o arquivo `experiment-pipeline` a partir da prosa (A) ou do export do diagrama de experimento (C).

A métrica primária foi a fidelidade da primeira entrega em um checklist congelado: **0,690** para A e **0,971** para C. C - A = **+0,281**, IC 95% **[+0,227; +0,335]**. A regra pré-registrada só considerava o resultado positivo se o limite inferior desse intervalo fosse maior que 0, então o resultado é positivo. C ficou acima de A nos 9 pares.

| Medida | A prosa | C export do diagrama de experimento | C - A (IC 95%) |
|---|---|---|---|
| Fidelidade da primeira entrega (primária) | 0,690 | 0,971 | +0,281 [+0,227; +0,335] |
| Correções necessárias | 12,89 | 1,22 | -11,67 [-14,00; -9,33] |
| Tokens excluindo leituras de cache | 21.931 | 15.525 | -6.406 [-9.830; -2.535] |
| Tempo de parede | 44,7 s | 27,9 s | -16,9 s [-24,0; -8,2] |
| Perguntas bloqueantes | 0 | 0 | 0 |

Os valores são médias de 9 execuções por condição. Nenhuma das duas condições fez pergunta bloqueante.

Limitações:

- O agente conseguia vasculhar o disco da máquina onde as execuções rodaram. Leu cópias das skills e listou os caminhos dos docs de referência, mas não abriu nenhum deles. As chamadas estão registradas em [`audit/tool_calls.json`](../experiments/experiment-diagram-vs-prose/audit/tool_calls.json).
- O export entregue a C já está no formato alvo, então o teste mede conteúdo e estrutura juntos.
- O checklist é estrito e penaliza paráfrase.
- A análise rodou com `python3` porque o Docker não estava disponível. O [`Dockerfile`](../experiments/experiment-diagram-vs-prose/analysis/Dockerfile) está no pacote.

Esses resultados valem só para os 3 cenários sintéticos. Os logs brutos sanitizados estão publicados em [`raw/`](../experiments/experiment-diagram-vs-prose/raw), então qualquer pessoa pode recalcular a análise. Resultados: [`results.md`](../experiments/experiment-diagram-vs-prose/results.md). Para reproduzir, veja [`experiments/experiment-diagram-vs-prose/README.md`](../experiments/experiment-diagram-vs-prose/README.md).
