# Checkout: integration
> Everything below is decided. Ask only about "Open decisions".

- Objective: calcular o frete antes de fechar a compra

## Systems
### checkout
Status: build | Repo: shop

### shipping
Status: change | Stack: Go

### carrier
Status: existing
- Business note: transportadora terceirizada

## Shared resources
### rates-db
Status: build
- Type: database
- Technology: PostgreSQL
- Entities: rates
- Used by: shipping

## Integrations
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

### shipping -> carrier
- Protocol: SFTP
- Mode: async
- On failure: envia de novo no dia seguinte

### carrier -> shipping
- Protocol: e-mail
- Not applicable: destination endpoint; failure behavior

### shipping -> rates-db
- Protocol: SQL
- On failure: usa a última tabela lida
- Type: database
- Technology: PostgreSQL
- Entities: rates

## Open decisions
- Author's question about shipping Quote: o preço vale por quanto tempo?
- Author's question about carrier: o contrato atual cobre o Norte?
- rates-db: owner not defined
- checkout -> shipping Quote: failure behavior not defined
- checkout -> shipping Quote: protocol differs, "gRPC" in the relation and "HTTP", the default, in the endpoint
