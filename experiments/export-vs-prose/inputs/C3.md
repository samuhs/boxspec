# Orders and stock
> Everything below is decided. For Open decisions, follow the policy at the end.

- Objective: vender pela web sem prometer produto que não existe
- Business note: o estoque físico é a fonte da verdade

## Systems

### orders-api
Status: build | Project: Loja | Kind: api | Stack: FastAPI | Repo: orders-api
Requirements: p95 300 ms; disponibilidade 99,9%
Business note: atende só o canal web nesta fase

#### Build
- **POST /orders** | Protocol: HTTP | Auth: Bearer JWT | Requirements: p95 1,5 s | Relations: OrderService
  - Input: sku (string, required); quantity (integer, required, mínimo 1); coupon (string, optional)
  - Output: order_id (string, required)
  - Errors: 409 (sem estoque); 422 (quantidade inválida); 503 (estoque fora do ar)
  - Business note: rejeita pedido sem estoque
  - Logic: 1. consulta o estoque do sku -> 2. tem estoque? sim: calcula o total, com o cupom, e grava o pedido | não: responde 409
  - Example: `POST /orders` `{"sku":"abc","quantity":1,"coupon":"promo"}` -> `{"order_id":"ord-1"}`
  - Scenarios:
    - Given auth Bearer JWT e tem estoque? sim, When POST /orders com quantity mínimo 1, Then order_id
    - Given sem estoque, When POST /orders, Then 409
    - Given quantidade inválida, When POST /orders, Then 422
    - Given estoque fora do ar, When POST /orders, Then 503
- **GET /orders/{order_id}** | Protocol: HTTP | Auth: Bearer JWT | Relations: orders-db (SQL)
  - Input: order_id (string, required)
  - Output: status (string, required: recebido, pago ou cancelado)
  - Example: `GET /orders/ord-1` -> `{"status":"recebido"}`
  - Scenario: Given auth Bearer JWT, When GET /orders/{order_id}, Then status em {recebido, pago, cancelado}
- **GET /health** | Protocol: HTTP | Not applicable: input; error responses; authentication
  - Output: status (string, required)
  - Example: `GET /health` -> `{"status":"ok"}`
- **OrderService** | Kind: domain service | Responsibility: valida estoque, calcula total e grava o pedido | Relations: orders-db (SQL); stock-api GET /stock/{sku}
- **orders-db** | Type: database | Technology: PostgreSQL | Entities: orders; coupons | Used by: OrderService; GET /orders/{order_id}

### stock-api
Status: change | Project: Estoque | Kind: api | Stack: Go | Repo: stock-api
Relations: orders-api

#### Build
- **GET /stock/{sku}** | Protocol: HTTP | Auth: API key | Requirements: p95 100 ms | Relations: StockCounter
  - Input: sku (string, required)
  - Output: sku (string, required); available (integer, required, já desconta as reservas)
  - Errors: 404 (sku desconhecido)
  - Custom field "Cache": nenhum, porque o saldo muda a cada venda
  - Example: `GET /stock/abc` -> `{"sku":"abc","available":1}`
  - Scenarios:
    - Given auth API key, When GET /stock/{sku}, Then sku e available (já desconta as reservas)
    - Given sku desconhecido, When GET /stock/{sku}, Then 404

#### Change
- **StockCounter** | Responsibility: soma entradas e passa a descontar reservas | Relations: stock-db (SQL)

#### Do not modify
- **stock-db** | Type: database | Technology: MySQL | Entities: entries; reservations | Used by: StockCounter

## Integrations
- **orders-api OrderService -> stock-api GET /stock/{sku}** | Protocol: HTTP/JSON | Mode: sync | Timeout: 1 s | On failure: recusa o pedido com 503 | Business note: consulta um sku por vez | Contract: see `stock-api GET /stock/{sku}` above (do not duplicate)
  - Scenarios:
    - sku com estoque: pedido criado
    - stock-api fora do ar: pedido recusado com 503
- **stock-api -> orders-api** | Protocol: webhook | Mode: async | Requirements: p95 300 ms; disponibilidade 99,9% | Business note: avisa quando um produto volta ao estoque

## Open decisions
> Policy: se não houver resposta, assuma a opção mais simples compatível com o desenho e registre a suposição.

- orders-api GET /orders/{order_id}: error responses not defined
- stock-api -> orders-api: destination endpoint not defined
- stock-api -> orders-api: failure behavior not defined
- Author's question about stock-api -> orders-api: avisa também quando a volta vem de um pedido cancelado?
