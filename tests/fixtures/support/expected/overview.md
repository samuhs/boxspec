# Support agent
> Everything below is decided. Ask only about "Open decisions".

- Objective: responder dúvidas sobre pedidos sem abrir chamado
- Custom field "Prazo": piloto em março

## Systems
### support-agent
Status: build | Stack: Python | Repo: support-agent
Requirements: p95 5 s

### orders-api
Status: build | Stack: FastAPI | Repo: orders-api
Requirements: p95 300 ms; availability 99.9%

## Relations
- support-agent Planner -> orders-api find_orders
- support-agent Planner -> orders-api GET /orders/{id}
- support-agent -> orders-api GET /orders

## Contracts
### support-agent Planner -> orders-api find_orders
- Protocol: MCP
- Mode: sync
- Timeout: 2 s
- On failure: pede para o cliente tentar mais tarde
- Custom field "Limite de uso": 3 chamadas por conversa
- Used by: support-agent Planner
- Type: tool
- Description: busca os pedidos de um cliente pelo e-mail
- Input: email (string, required)
- Output:
  - orders (Order[], required): do mais novo para o mais antigo
- Requirements: p95 300 ms; availability 99.9%
- Custom field "Exemplo de uso":

```text
cliente: cadê meu pedido?
agente: find_orders(email)
```

- Business note: nunca devolve dados de pagamento

### support-agent Planner -> orders-api GET /orders/{id}
- Protocol: HTTP
- Mode: sync
- Input: id (string, required)
- Output: status (string, required)
- Errors:
  - 404: pedido desconhecido
- Authentication: API key
- Requirements: p95 50 ms; volume 200 req/s; availability 99.9%
- Custom field "Cache": 30 s por pedido

### support-agent -> orders-api GET /orders
- Protocol: HTTP
- Authentication: API key
- Requirements: p95 300 ms; availability 99.9%

## Open decisions
- orders-api GET /orders: input not defined
- orders-api GET /orders: output not defined
- orders-api GET /orders: error responses not defined
- support-agent Planner -> orders-api GET /orders/{id}: failure behavior not defined
- support-agent -> orders-api GET /orders: failure behavior not defined
