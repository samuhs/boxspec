# checkout
> Everything below is decided. Ask only about "Open decisions".

Status: build | Repo: shop

- Relations: shipping Quote

## Build
### POST /checkout
- Protocol: HTTP
- Input: cart_id (string, required)
- Output: order_id (string, required)
- Errors:
  - 409: carrinho vazio

### GET /health
- Protocol: HTTP
- Output: status (string, required)
- Not applicable: input; error responses; authentication

## Contracts
### checkout -> shipping Quote
- Protocol: see "Open decisions"
- Mode: sync
- Timeout: 2 s
- Input: zip_code (string, required)
- Output:
  - price (integer, required): em centavos
- Errors:
  - CEP não atendido
- Authentication: mTLS

## Open decisions
- checkout: stack not defined
- Author's question about checkout:

```text
reaproveita o carrinho atual?
se sim, quem migra os dados?
```

- checkout POST /checkout: authentication not defined
- Author's question about shipping Quote: o preço vale por quanto tempo?
- checkout -> shipping Quote: failure behavior not defined
- checkout -> shipping Quote: protocol differs, "gRPC" in the relation and "HTTP", the default, in the endpoint
