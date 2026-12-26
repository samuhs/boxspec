# Experimento 5 (C3) — Saída real do exportador `agent-compact` (PR #70) — Pré-registro

Data do pré-registro: 2026-12-25 (BRT). Commit próprio, anterior a qualquer execução de C3.

## Origem de C3
- Repositório público `samuhs/boxspec`, PR draft #70, commit `9bb02282e37557d07347fe7825f555cc8b38336d`.
- Comandos: `npm ci && npm run build && node dist/cli/main.js export examples/orders/orders.boxspec.json --format agent-compact`.
- Saída `examples/orders/export/agent-compact.md`: byte a byte igual ao arquivo commitado no PR e igual entre 2 execuções. SHA-256 `1c2c8625ae9116a9e7ff8cefd763ae8d2d6822720b9b04cfe9268f7e39a3b59f`.
- Copiada **sem edição** para `inputs/C3.md` (mesmo SHA-256).
- Tamanho (`wc -w`): C3 = 622 palavras (4.117 bytes, 72 linhas). Comparadores: A 117, B 737, C 1.122, C2 651. C3 é −4,5% vs C2, −15,6% vs B, −44,6% vs C.

## Checagem de equivalência (`inputs/equivalence-checklist.md`, 23 itens)
| # | Em C3? | Evidência em `inputs/C3.md` |
|---|---|---|
| 1 | Sim | título `# Orders and stock` |
| 2 | Sim | `Objective: vender pela web sem prometer produto que não existe` |
| 3 | Sim | `Business note: o estoque físico é a fonte da verdade` |
| 4 | Sim | `Status: build \| Project: Loja \| Kind: api \| Stack: FastAPI \| Repo: orders-api` |
| 5 | Sim | `Requirements: p95 300 ms; disponibilidade 99,9%` (orders-api) |
| 6 | Sim | `Business note: atende só o canal web nesta fase` |
| 7 | Sim | `Input: sku (string, required); quantity (integer, required, mínimo 1); coupon (string, optional)`, `Protocol: HTTP` |
| 8 | Sim | `Output: order_id (string, required)` |
| 9 | Sim | `Errors: 409 (sem estoque); 422 (quantidade inválida); 503 (estoque fora do ar)` |
| 10 | Sim | `Auth: Bearer JWT \| Requirements: p95 1,5 s \| Relations: OrderService`, `Business note: rejeita pedido sem estoque` |
| 11 | Sim | `Logic: 1. consulta o estoque do sku -> 2. tem estoque? sim: calcula o total, com o cupom, e grava o pedido \| não: responde 409` |
| 12 | Sim | `GET /orders/{order_id}`: HTTP, `order_id (string, required)`, `status (string, required: recebido, pago ou cancelado)`, `Auth: Bearer JWT`, `Relations: orders-db (SQL)` |
| 13 | Sim | `orders-api GET /orders/{order_id}: error responses not defined` |
| 14 | Sim | `GET /health`: HTTP, `status (string, required)`, `Not applicable: input; error responses; authentication` |
| 15 | Sim | `OrderService`: domain service, `valida estoque, calcula total e grava o pedido`, `orders-db (SQL); stock-api GET /stock/{sku}` |
| 16 | Sim | `orders-db`: PostgreSQL, `orders; coupons`, `Used by: OrderService; GET /orders/{order_id}` |
| 17 | Sim | stock-api: `Status: change \| Project: Estoque \| Kind: api \| Stack: Go \| Repo: stock-api`, `Relations: orders-api` |
| 18 | Sim | `GET /stock/{sku}`: HTTP, `sku (string, required)`, `available (integer, required, já desconta as reservas)`, `404 (sku desconhecido)`, `Auth: API key`, `p95 100 ms`, `Relations: StockCounter`, `Custom field "Cache": nenhum, porque o saldo muda a cada venda` |
| 19 | Sim | seção `#### Change`: `StockCounter`, `soma entradas e passa a descontar reservas`, `stock-db (SQL)` |
| 20 | Sim | seção `#### Do not modify`: `stock-db`, MySQL, `entries; reservations`, `Used by: StockCounter` |
| 21 | Sim | `HTTP/JSON \| Mode: sync \| Timeout: 1 s \| On failure: recusa o pedido com 503 \| Business note: consulta um sku por vez`; cenários `sku com estoque: pedido criado` e `stock-api fora do ar: pedido recusado com 503` |
| 22 | Sim | `Protocol: webhook \| Mode: async \| Requirements: p95 300 ms; disponibilidade 99,9% \| Business note: avisa quando um produto volta ao estoque` |
| 23 | Sim | `destination endpoint not defined`; `failure behavior not defined`; `avisa também quando a volta vem de um pedido cancelado?` |

**Cobertura: 23/23.**

Diferenças de C3 para C2 (protótipo escrito à mão), por `diff`:
1. Aviso do topo: C3 `> Everything below is decided. For Open decisions, follow the policy at the end.`; C2 tinha `Single-file export.` e negrito em Open decisions.
2. Cenários GWT de POST /orders, GET /orders/{order_id} e GET /stock/{sku} mais literais ao desenho (sem as paráfrases "válida", "sku com estoque", ">= 1", "retorna", "order_id existente", "sku conhecido").
3. Cenários da integração `OrderService -> GET /stock/{sku}` copiados literalmente (`sku com estoque: pedido criado`), sem reformulação GWT.
4. Nota de `available` após vírgula em vez de dois-pontos.

Nenhuma dessas diferenças remove um fato do checklist nem acrescenta fato de domínio. Os acréscimos são os mesmos tipos estruturais/genéricos aceitos para C2: a política padrão de Open decisions (idêntica à de C2), placeholders de exemplo (`abc`, `1`, `promo`, `ord-1`, `ok`) e cenários derivados dos contratos. A linha `Contract: see ... above (do not duplicate)` é igual à de C2.

## Pergunta primária
C3 (saída real do exportador) reproduz C2 (protótipo)? Critério pré-registrado, todos obrigatórios:
1. 15/15 testes na primeira passada em todas as 9 rodadas de C3;
2. 0 perguntas em todas as 9 rodadas de C3;
3. fidelidade não pior que C2: o IC 95% bootstrap agrupado de `tests_passed(C3) − tests_passed(C2)` inclui 0 ou fica acima de 0 (limite inferior ≥ 0). Como C2 já tem 15/15 em todas as rodadas, isso equivale a C3 não perder testes.

Secundário, descritivo: tokens (excl. cache read) e perguntas de C3 vs C2, C3 vs B e C3 vs A; custo até 100% (rodadas de correção, tokens e tempo até 15/15).

## Delineamento (réplica do Experimento 2)
- 3 fluxos (`superpowers`, `pstack`, `aihero`) com os mesmos pins/configs de `claude-configs/<flow>` × C3 × n = 3 = **9 rodadas**.
- Modelo `claude-opus-5-6`, Claude Code 2.1.358, `claude -p --output-format json --permission-mode bypassPermissions`, `--max-turns 60`, timeout 1800 s.
- Mesmo `inputs/wrapper.md`; respondedor automático igual ao do piloto/Exp2, recebendo `inputs/C3.md` como especificação do braço C3; até 5 retomadas por perguntas.
- Suíte congelada `acceptance/run_acceptance.py` (T01–T15), SHA-256 `9f6b2dc18104a023d102c1cf6742ca10646dd91233330a4423740401427fb462`.
- Ordem: `schedule_c3.json`, seed fixa `20261227`, mesma construção de `schedule_c2.json` (`random.Random(seed).shuffle`).
- Runner: `run_c3.py`, adaptado de `exp4_warm_cache/run_exp4.py` (primeira passada idêntica a `runner/run_parallel.py`). Workspaces novos em `exp5_c3_real_exporter/runs/` e configs novas em `exp5_c3_real_exporter/claude-configs-runs/`; nunca escreve em `runs/`, `claude-configs-runs/` ou `exp4_warm_cache/`.
- **Correção imediata:** se a primeira passada ficar < 15/15, o mesmo worker aplica na hora o protocolo do Exp3 na mesma sessão: `claude -p <feedback> --resume <session_id>`, feedback de `feedback_mapping.json` (cópia idêntica à do Exp3, SHA-256 `c8f132bfc912a6f23933b8d2e8d19a0cf1020ac15409bccfd0d5356475fb4cb4`), no máximo 5 rodadas, nova pontuação após cada rodada. Registra rodadas, tokens e tempo de parede até 15/15 (ou censura em 5 rodadas).
- **Concorrência e portas:** no máximo 3 em paralelo. O Exp4 (warm cache) roda ao mesmo tempo nesta máquina com 3 workers nas portas 8080/8081, 8180/8181, 8280/8281 (mocks 18888–18890, dead 18999–19001), e a suíte mata processos nas portas do worker (`fuser -k`). Para não interferir, o C3 usa portas disjuntas: 8380/8381, 8480/8481, 8580/8581 (mocks 18891–18893, dead 19002–19004), passadas por `ORDERS_PORT`/`STOCK_PORT`/`STOCK_API_URL` como no piloto. Para dividir o limite de uso da assinatura, começa com 2 workers enquanto o Exp4 estiver ativo; pode subir para 3 quando o Exp4 terminar. A concorrência real é registrada. Desvio em relação ao Exp2: portas diferentes (o wrapper manda respeitar as variáveis de porta) e possível concorrência menor.
- Falhas de infraestrutura (erro do CLI, timeout, falha do harness, sessão ausente): nova tentativa uma única vez, do zero, em diretório novo, com a tentativa anterior arquivada e registrada. Limite de uso/taxa: parada limpa, registro, retomada posterior.

## Métricas
- Primeira passada: `tests_passed`/15, `questions_count`, `total_tokens_excl_cache_read` = input + output + cache_creation do `modelUsage` da última rodada do agente (inclui subagentes), mesma definição do piloto/Exp2; `total_tokens_incl_cache_read` reportado junto. Tokens do respondedor separados.
- Correções: `correction_rounds`; tokens de correção = `modelUsage` cumulativo após a última correção − `modelUsage` da primeira passada (como no Exp3); tempo de parede das correções.

## Análise
- Comparadores reutilizados sem reexecução: C2 (9 rodadas do Exp2, `results/raw`), B e A (9 rodadas cada do piloto).
- Mesmo método de `runner/analyze_c2.py`: diferença de médias, IC 95% bootstrap com 10.000 reamostragens, seed determinística `20261224 + int(sha256("20261224|escopo|par|métrica")[:8], big) % 1000000`; por fluxo e agrupado. Pares: C3−C2, C3−B, C3−A. Métricas: tokens excl./incl. cache read, perguntas, testes aprovados.
- Sensibilidade pós-hoc sem `pstack_B_r3`, marcada como não pré-registrada.
- Saídas em `exp5_c3_real_exporter/`: `analyze_c3.py`, `c3_runs.csv`, `c3_analysis.json`, `RESULTS.md`.
