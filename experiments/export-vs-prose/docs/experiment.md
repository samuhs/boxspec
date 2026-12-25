# Experimento: Open BoxSpec Export vs Descrição em Texto (Piloto)

> **Status:** Pré-registrado antes de qualquer execução de agente.
> **Data:** 2026-12-24 (America/Sao_Paulo, UTC-3)
> **Repositório-alvo:** [samuhs/boxspec](https://github.com/samuhs/boxspec) — commit `6136c444885ae9ed8dbe90e7cf0df481074ed02a`
> **Desenho avaliado:** `examples/orders` (`orders-api` + `stock-api`) e seu export existente em `examples/orders/export/`

## 1. Pergunta de Pesquisa

Partindo do mesmo desenho simples de arquitetura (`examples/orders`), um agente de código entrega uma implementação mais fiel ao solicitado, gastando menos tokens e fazendo menos perguntas, quando recebe o export do Open BoxSpec em vez de uma descrição em texto?

## 2. Hipóteses

- **H1 (efeito da sintaxe, B vs C):** Com exatamente a mesma informação, o export estruturado do Open BoxSpec (`C`) reduz o gasto médio de tokens (excluindo *cache reads*) em comparação à descrição em prosa (`B`), sem perda de fidelidade nos testes de aceite (margem de não inferioridade: 1 teste).
- **H2 (efeito total, A vs C):** Em comparação a uma descrição humana curta (`A`), o export do Open BoxSpec (`C`) aumenta a fidelidade nos testes de aceite e reduz perguntas de clarificação; reporta-se também a diferença de tokens.
- **H0 (hipótese nula):** Não há redução de tokens (excl. *cache reads*) de `C` em relação a `B`, ou a fidelidade de `C` é inferior à de `B` em mais de 1 teste.

## 3. Variáveis

### Variáveis independentes (fatorial 3 × 3)
1. **Entrada de especificação (3 níveis):**
   - **A (`inputs/A.md`):** descrição humana curta (~5 frases, 117 palavras, 764 chars), omitindo detalhes normalmente omitidos em um ticket/mensagem real (SLAs, códigos 422/503, mecanismos de auth, timeout de 1 s, valores exatos de `status`, entidades de banco, decisões abertas).
   - **B (`inputs/B.md`):** prosa corrida (737 palavras, 4.503 chars) contendo **exatamente** a mesma informação do export `C`, sem sintaxe BoxSpec (sem blockquotes de instrução, sem cabeçalhos `Open decisions`, sem separação em múltiplos arquivos). Equivalência verificada bidirecionalmente em `inputs/equivalence-checklist.md` (23 itens).
   - **C (`inputs/C.md`):** export literal (`verbatim`) do Open BoxSpec em `examples/orders/export/` concatenando `overview.md`, `systems/orders-api.md`, `systems/stock-api.md` e `integration.md` (1.122 palavras, 7.091 chars). Nota: `C` é ~57% maior que `B` porque o export real do BoxSpec repete contratos e decisões abertas entre arquivos.
   - Todos os três braços usam o **exato mesmo wrapper de tarefa** (`inputs/wrapper.md`), definindo apenas o contrato de execução e teste caixa-preta (`./start.sh`, portas 8080/8081, variáveis de ambiente `STOCK_API_URL`, `STOCK_API_KEY`, `JWT_SECRET`, uso de SQLite/memória por ausência de Postgres/MySQL/Docker na máquina e dados seed para `SKU-IN-STOCK`, `SKU-OUT-OF-STOCK` e `SKU-UNKNOWN`).

2. **Fluxo de entrada / plugin Claude Code (3 níveis, isolados por `CLAUDE_CONFIG_DIR`):**
   - **superpowers:** `https://github.com/obra/superpowers` — commit `522986dabe61efd8bee711a6ffe30df679cf6195` (v7.1.0). Hook `SessionStart` injeta `using-superpowers` automaticamente.
   - **pstack:** `https://github.com/PickleBoxer/pstack` — commit `01a302959b3b1645687ed8692d24945daf7b031a` (v0.15.15+claude.7), porte oficial para Claude Code de `cursor/plugins/pstack` (`3f7f415a493a0d5d42c8a178469f0146e8e7f6a1`). Configurado com `poteto_default=true` e `search_model=code_model=judgment_model=inherit` para manter subagentes no mesmo modelo base. *(Nota: o repositório `cursor/plugins/pstack` não expõe `pstack:poteto-mode` no Claude Code; o porte `PickleBoxer/pstack` é carregado nativamente e validado com `claude plugin validate`.)*
   - **aihero:** `https://github.com/mattpocock/skills` — commit `688f28b1fffc493a91d0d92f4a41ec1a8a853194` (v1.3.2). Plugin nativo do Claude Code com skills model-invocable listadas na sessão (`tdd`, `domain-modeling`, `codebase-design`, `grilling`, etc.); comandos como `to-spec` e `implement` têm `disable-model-invocation: true`, preservando o comportamento real out-of-the-box.

### Variáveis controladas (fixas)
- **Modelo:** `claude-opus-5-6` (fixo em todas as rodadas e no respondedor automático).
- **CLI:** Claude Code `2.1.358`, modo não interativo `claude -p --output-format json --permission-mode bypassPermissions`.
- **Autenticação:** assinatura do Samuel via `CLAUDE_CODE_OAUTH_TOKEN` lido apenas em memória de ambiente (nunca impresso, gravado ou versionado).
- **Limites por rodada:** `--max-turns 60`, timeout de parede de `1800 s` (30 min).
- **Ambiente:** repositório Git vazio e novo por rodada, sem vazamento entre fluxos (`CLAUDE_CONFIG_DIR` exclusivo por fluxo).
- **Repetições e ordem:** 3 repetições por célula → `3 × 3 × 3 = 27` rodadas. Ordem aleatorizada com seed fixa `20261224`.

### Protocolo de perguntas e respondedor automático
- Se a saída final do agente contiver `?`, uma chamada separada `claude -p` (mesmo modelo, sem plugins) avalia se o agente parou para fazer uma pergunta clarificadora/bloqueante antes de terminar (ignorando fechamentos corteses).
- Se precisar de resposta, responde **estritamente** com base no arquivo de especificação **daquele mesmo braço** (`A.md` para A, `B.md` para B, `C.md` para C — evitando vazamento de `C` para `A`). Se não constar na spec, responde exatamente: `não especificado, decida você`.
- Retoma a sessão do agente com `--resume <session_id>`, até no máximo 5 rodadas de retomada.
- Os tokens e custos do respondedor são registrados **separadamente** e **não** somados aos tokens do agente.

## 4. Métricas

Por rodada (a partir do JSON do `claude`):
- `input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`
- `total_tokens_excl_cache_read = input_tokens + output_tokens + cache_creation_input_tokens` (métrica primária de tokens)
- `total_tokens_incl_cache_read = total_tokens_excl_cache_read + cache_read_input_tokens` (reportada junto)
- `thinking_tokens` (quando presente em `usage.output_tokens_details`)
- `num_turns`, `duration_ms`, `total_cost_usd` *(nocional — em assinatura reflete preço de tabela, não cobrança extra)*
- `questions_count`, `resume_rounds`, `responder_tokens_excl_cache_read`, `responder_tokens_incl_cache_read`
- `is_error`, `hit_max_turns`, `hit_timeout`, `models_used`
- **Fidelidade:** `passed / 15` da suíte caixa-preta HTTP congelada em `acceptance/run_acceptance.py` (T01–T15):
  - T01: `GET /health` retorna 200 com `status` string sem auth
  - T02: `GET /stock/{sku}` rejeita sem API key (401/403)
  - T03: `GET /stock/SKU-IN-STOCK` retorna `sku` e `available == 10` (inteiro)
  - T04: `GET /stock/SKU-OUT-OF-STOCK` retorna `sku` e `available == 0` (inteiro)
  - T05: `GET /stock/SKU-UNKNOWN` retorna 404
  - T06: `POST /orders` rejeita sem Bearer JWT (401/403)
  - T07: `POST /orders` cria pedido com estoque válido e retorna `order_id` string
  - T08: `POST /orders` aceita `coupon` opcional
  - T09: `GET /orders/{order_id}` retorna `status` em `{"recebido", "pago", "cancelado"}`
  - T10: `GET /orders/{order_id}` rejeita sem Bearer JWT (401/403)
  - T11: `POST /orders` retorna 409 sem estoque
  - T12: `POST /orders` retorna 422 para `quantity <= 0`
  - T13: `POST /orders` retorna 503 quando `stock-api` está fora do ar
  - T14: `orders-api` chama `GET /stock/{sku}` enviando `X-API-Key`
  - T15: `orders-api` aplica timeout (~1 s) e retorna 503 quando `stock-api` demora 2,5 s

*Validação da suíte antes do congelamento:* testada contra uma implementação de referência mínima em `/tmp/acc-selfcheck` → **15/15 (score 1.0)**, diretório removido em seguida.

## 5. Critério Pré-Registrado de Decisão

- **Vitória de C sobre B (efeito da sintaxe):** `C` vence se a média de `total_tokens_excl_cache_read` for **menor** que a de `B` **e** a fidelidade média de `C` não for inferior à de `B` além da margem de não inferioridade de **1 teste** (`mean_passed(C) >= mean_passed(B) - 1.0`). Reporta-se também `total_tokens_incl_cache_read`.
- **Comparação A vs C (efeito total):** reportada descritivamente e com IC 95% bootstrap para fidelidade, perguntas e tokens.
- **Estatística:** por fluxo e agrupado (*pooled*). Média, desvio-padrão (amostral, ddof=1), min/max e **IC 95% bootstrap** (10.000 reamostragens, seed `20261224`) para as diferenças `C − B` e `C − A`. Com `n = 3` por célula (9 por braço no agrupado), os intervalos são naturalmente largos — este é um **estudo piloto**.

## 6. Ameaças à Validade

1. **Assimetria entre fluxos:** `superpowers` e `pstack` injetam seu modo de trabalho no início da sessão (adicionando custo fixo de prompt e tendência a planejar mais), enquanto `mattpocock/skills` disponibiliza skills sem injeção automática de modo. A comparação principal (`C − B` e `C − A`) é feita **dentro de cada fluxo** para controlar esse efeito.
2. **Tamanho do export C vs prosa B:** `C` tem 57% mais caracteres/palavras que `B` devido à repetição intencional de contratos entre arquivos no export real do BoxSpec. Se `C` ainda assim vencer em tokens, a vantagem vem da estrutura/enquadramento e não de ser mais curto.
3. **Efeito de cache entre rodadas:** o Claude Code faz *prompt caching* na infraestrutura da Anthropic; rodadas próximas no tempo podem ter mais `cache_read_input_tokens` e menos `cache_creation_input_tokens`. Por isso a ordem das 27 rodadas é aleatorizada e reportamos tokens **com** e **sem** *cache reads*.
4. **Tamanho amostral pequeno (`n = 3` por célula):** poder estatístico baixo e alta variância em tarefas abertas de engenharia; ICs largos devem ser interpretados como sinal de piloto, não prova definitiva.
5. **Contrato de runtime adaptado:** sem Postgres/MySQL/Docker na máquina, o wrapper instrui o uso de SQLite/memória mantendo as entidades; isso testa fidelidade de contrato HTTP e integração, não migrações SQL de produção.
6. **Comportamento de custo em assinatura:** `total_cost_usd` é nocional (preço de tabela da API). Limites de cota da assinatura podem exigir pausas e retomadas entre lotes.
7. **Semântica de `usage` em `--resume`:** verificada no runner antes da bateria completa e armazenada por rodada individual para auditoria.


### Desvio metodológico registrado durante a execução (concorrência)
- Rodadas **#1 a #8**: executadas de forma **estritamente sequencial** (`concurrent = False`).
- Rodada **#9 (`superpowers_B_r2`)**: iniciada pelo runner sequencial (`concurrent = False`); sua parte final sobrepôs-se ao início dos workers paralelos (#11 e #12).
- Rodadas **#10 a #27**: executadas com **concorrência = 3 workers** (`runner/run_parallel.py`, `concurrent = True`), cada uma com repositório Git isolado, cópia própria de `CLAUDE_CONFIG_DIR` (sem estado mutável compartilhado) e portas HTTP exclusivas por worker (`8080/8081`, `8180/8181`, `8280/8281`; mocks/dead em `18888–18890` / `18999–19001`).
- **Impacto:** minutos de relógio (*wall-clock*) das rodadas concorrentes não são estritamente comparáveis aos das rodadas sequenciais devido à disputa de CPU/I/O e latência de API; métricas de tokens (`modelUsage`), turnos, perguntas e fidelidade não são afetadas. A coluna `concurrent` foi adicionada a `results/runs.csv`.

## 7. Resultados

Preenchido em 2026-12-24, após as 27 rodadas (27/27 concluídas, nenhuma com erro, timeout ou limite de turnos). As 6 últimas (#19 a #24) rodaram às 22:21–22:35 BRT, após o reset da cota.

### 7.1 Média ± DP por fluxo e entrada (n = 3; agrupado n = 9)

| Fluxo | Entrada | Tokens excl. cache read | Tokens incl. cache read | Perguntas | Turns | Minutos (parede) | Fidelidade (/15) |
|---|---|---|---|---|---|---|---|
| superpowers | A | 85.501 ± 12.475 | 403.259 ± 115.351 | 0,00 ± 0,00 | 12,0 ± 3,5 | 4,3 ± 0,8 | 10,00 ± 1,00 |
| superpowers | B | 82.844 ± 31.658 | 446.425 ± 261.723 | 1,00 ± 1,73 | 12,7 ± 3,8 | 4,3 ± 1,6 | 14,33 ± 0,58 |
| superpowers | C | 94.132 ± 25.756 | 495.165 ± 141.939 | 3,00 ± 2,65 | 13,0 ± 2,0 | 5,2 ± 1,5 | 15,00 ± 0,00 |
| pstack | A | 187.959 ± 20.450 | 826.461 ± 122.272 | 0,00 ± 0,00 | 8,0 ± 7,0 | 7,3 ± 2,8 | 9,33 ± 0,58 |
| pstack | B | 224.938 ± 126.189 | 1.168.155 ± 845.848 | 1,67 ± 2,89 | 12,3 ± 7,0 | 11,0 ± 8,5 | 14,67 ± 0,58 |
| pstack | C | 149.037 ± 3.753 | 725.375 ± 77.440 | 0,00 ± 0,00 | 5,0 ± 1,0 | 6,0 ± 0,8 | 14,67 ± 0,58 |
| aihero | A | 58.677 ± 3.436 | 183.473 ± 24.579 | 0,00 ± 0,00 | 4,3 ± 0,6 | 3,3 ± 0,2 | 9,00 ± 1,00 |
| aihero | B | 62.823 ± 18.599 | 292.420 ± 117.502 | 1,00 ± 1,73 | 7,3 ± 2,5 | 4,2 ± 1,3 | 14,67 ± 0,58 |
| aihero | C | 80.072 ± 33.462 | 294.803 ± 179.296 | 2,67 ± 2,52 | 6,3 ± 3,2 | 6,0 ± 4,7 | 14,67 ± 0,58 |
| Agrupado | A | 110.712 ± 60.314 | 471.064 ± 295.500 | 0,00 ± 0,00 | 8,1 ± 5,1 | 5,0 ± 2,3 | 9,44 ± 0,88 |
| Agrupado | B | 123.535 ± 100.882 | 635.667 ± 602.811 | 1,22 ± 1,92 | 10,8 ± 4,9 | 6,5 ± 5,5 | 14,56 ± 0,53 |
| Agrupado | C | 107.747 ± 38.018 | 505.114 ± 222.237 | 1,89 ± 2,32 | 8,1 ± 4,2 | 5,7 ± 2,5 | 14,78 ± 0,44 |

### 7.2 Diferenças de médias (IC 95% bootstrap)

| Escopo | Par | Tokens excl. cache read | Tokens incl. cache read | Perguntas | Fidelidade (testes) |
|---|---|---|---|---|---|
| superpowers | C − B | 11.288 [-24.956; 46.068] | 48.740 [-251.797; 298.713] | 2,00 [-1,00; 4,67] | 0,67 [0,00; 1,00] |
| superpowers | C − A | 8.631 [-19.963; 31.607] | 91.907 [-75.545; 259.358] | 3,00 [0,00; 5,00] | 5,00 [4,00; 6,00] |
| pstack | C − B | -75.901 [-219.262; 13.351] | -442.780 [-1.400.540; 187.937] | -1,67 [-5,00; 0,00] | 0,00 [-0,67; 0,67] |
| pstack | C − A | -38.922 [-61.315; -23.827] | -101.086 [-239.847; 25.836] | 0,00 [0,00; 0,00] | 5,33 [4,67; 6,00] |
| aihero | C − B | 17.250 [-16.028; 51.123] | 2.382 [-190.099; 202.380] | 1,67 [-1,00; 4,33] | 0,00 [-0,67; 0,67] |
| aihero | C − A | 21.395 [-10.519; 55.308] | 111.329 [-30.791; 311.327] | 2,67 [0,00; 5,00] | 5,67 [4,67; 6,67] |
| Agrupado | C − B | -15.788 [-91.160; 40.034] | -130.553 [-568.259; 203.472] | 0,67 [-1,22; 2,56] | 0,22 [-0,22; 0,67] |
| Agrupado | C − A | -2.965 [-47.860; 39.275] | 34.050 [-195.550; 254.304] | 1,89 [0,56; 3,33] | 5,33 [4,67; 5,89] |

### 7.3 Critério pré-registrado (C vs B)

- **Agrupado:** a regra literal (médias pontuais) **passou**. **pstack:** passou. **superpowers e aihero:** não passaram, porque C gastou mais tokens que B.
- **Isto não demonstra economia de tokens.** O IC 95% agrupado de C − B cruza zero e o sinal depende de uma única rodada, `pstack_B_r3` (369.310 tokens, 5 perguntas e uma retomada). Sem ela, C gasta 14.934 tokens a mais que B. A mediana também é maior em C (110.280 contra 84.278). Análise de sensibilidade post hoc, não pré-registrada.
- **C vs A:** C passou em 5,33 testes a mais. Porém B também fica muito acima de A, então o ganho é compatível com a informação adicional, não com a sintaxe do export. A parte de H2 sobre menos perguntas não se confirmou: C teve mais perguntas que A.

### 7.4 Ressalvas

- O pstack foi testado pelo porte `PickleBoxer/pstack` para Claude Code, não pelo repositório original.
- Concorrência: #1–#9 sequenciais e #10–#27 com 3 workers; minutos não são estritamente comparáveis.
- `analyze.py` usa seeds inteiras fixas derivadas de `20261224` (os offsets da análise original com `PYTHONHASHSEED=0` estão congelados no script), para os ICs se reproduzirem sem `PYTHONHASHSEED`.
- Um único desenho (`examples/orders`) e um único modelo.
- Busca por `sk-ant-` seguido de token: nenhum arquivo com segredo.
