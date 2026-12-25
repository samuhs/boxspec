# Checklist de Equivalência Informacional: B (prosa) vs C (export BoxSpec)

Cada fato abaixo foi verificado bidirecionalmente entre `inputs/C.md` (export literal de `examples/orders/export/*.md`) e `inputs/B.md` (prosa sem sintaxe BoxSpec).

| # | Fato / Entidade / Campo | Presente em C? | Presente em B? | Presente em A? |
|---|---|---|---|---|
| 1 | Nome do projeto: `Orders and stock` | Sim (overview, integration) | Sim | Não (genérico "pedidos e estoque") |
| 2 | Objetivo: vender pela web sem prometer produto que não existe | Sim | Sim | Sim |
| 3 | Nota de negócio geral: o estoque físico é a fonte da verdade | Sim (overview) | Sim | Não |
| 4 | Sistema `orders-api`: status `build`, projeto `Loja`, kind `api`, stack `FastAPI`, repo `orders-api` | Sim | Sim | Parcial (nome + FastAPI) |
| 5 | Requisitos `orders-api`: p95 300 ms; disponibilidade 99,9% | Sim | Sim | Não |
| 6 | Nota de negócio `orders-api`: atende só o canal web nesta fase | Sim | Sim | Não |
| 7 | Endpoint `POST /orders`: HTTP, input `sku` (string, req), `quantity` (integer, req, mínimo 1), `coupon` (string, opt) | Sim | Sim | Parcial (sem tipos/obrig./mínimo 1) |
| 8 | Output `POST /orders`: `order_id` (string, req) | Sim | Sim | Não |
| 9 | Erros `POST /orders`: 409 sem estoque, 422 quantidade inválida, 503 estoque fora do ar | Sim | Sim | Parcial (só conflito genérico) |
| 10 | Auth `POST /orders`: Bearer JWT; req p95 1,5 s; relação `OrderService`; nota "rejeita pedido sem estoque" | Sim | Sim | Não |
| 11 | Lógica `POST /orders`: consulta estoque -> tem estoque? sim: calcula total com cupom e grava pedido; não: responde 409 | Sim | Sim | Parcial (sem cálculo/cupom explícito) |
| 12 | Endpoint `GET /orders/{order_id}`: HTTP, input `order_id` (string, req), output `status` (string, req: recebido, pago ou cancelado), auth Bearer JWT, relação `orders-db` (SQL) | Sim | Sim | Parcial (só rota/status) |
| 13 | Decisão aberta `GET /orders/{order_id}`: respostas de erro não definidas | Sim (orders-api.md) | Sim | Não |
| 14 | Endpoint `GET /health`: HTTP, output `status` (string, req), N/A input/erros/auth | Sim | Sim | Parcial (só rota) |
| 15 | Componente `OrderService`: domain service, valida estoque, calcula total e grava pedido, relações `orders-db` (SQL) e `stock-api GET /stock/{sku}` | Sim | Sim | Não |
| 16 | Banco `orders-db`: PostgreSQL, entidades `orders` e `coupons`, usado por `OrderService` e `GET /orders/{order_id}` | Sim | Sim | Não |
| 17 | Sistema `stock-api`: status `change`, projeto `Estoque`, kind `api`, stack `Go`, repo `stock-api`, relação com `orders-api` | Sim | Sim | Parcial (nome + Go) |
| 18 | Endpoint `GET /stock/{sku}`: HTTP, input `sku` (string, req), output `sku` (string, req) e `available` (integer, req, já desconta as reservas), erro 404 sku desconhecido, auth API key, req p95 100 ms, relação `StockCounter`, custom field `Cache`: "nenhum, porque o saldo muda a cada venda" | Sim | Sim | Parcial (só rota e saldo desconta reservas) |
| 19 | Componente `StockCounter` (status change): soma entradas e passa a descontar reservas, relação `stock-db` (SQL) | Sim | Sim | Não |
| 20 | Banco `stock-db` (existing / do not modify): MySQL, entidades `entries` e `reservations`, usado por `StockCounter` | Sim | Sim | Não |
| 21 | Contrato `OrderService -> GET /stock/{sku}`: HTTP/JSON, sync, timeout 1 s, on failure recusa pedido com 503, nota "consulta um sku por vez", cenários (sku com estoque -> pedido criado; stock-api fora do ar -> pedido recusado com 503) | Sim | Sim | Parcial (só consulta) |
| 22 | Contrato `stock-api -> orders-api`: webhook, async, nota "avisa quando um produto volta ao estoque", reqs p95 300 ms e disponibilidade 99,9% | Sim | Sim | Parcial (webhook async) |
| 23 | Decisões abertas `stock-api -> orders-api`: endpoint destino não definido; comportamento em falha não definido; dúvida do autor "avisa também quando a volta vem de um pedido cancelado?" | Sim | Sim | Não |

## Verificação de Direções
- **B ⊇ info(C):** Todos os 23 itens estão presentes em B sem omissão de campos, tipos, obrigatoriedade, notas, erros, SLAs, status, relações, cenários ou decisões abertas.
- **C ⊇ info(B):** Nenhuma informação de domínio, arquitetura, contrato ou decisão foi adicionada em B além do que está em C.
- **Diferença estrutural (isolada pelo par B vs C):** C usa cabeçalhos Markdown hierárquicos, blockquote explícito `> Everything below is decided. Ask only about "Open decisions".`, listas estruturadas, seção dedicada `## Open decisions` e separação por arquivo (`overview.md`, `systems/*.md`, `integration.md`, com repetição intencional de contratos entre arquivos). B apresenta o mesmo conteúdo em prosa corrida sem esses marcadores sintáticos.
