# Offer ranking
> Everything below is decided. Ask only about "Open decisions".

- Objective: ordenar ofertas para cada visita, com treino, avaliação e monitoramento
- Business note: o ranker próprio é a fonte da ordem; a loja só pede a lista

## Systems
### shop-api
Status: build | Kind: api | Stack: TypeScript | Repo: shop-api

### ranker
Status: build | Kind: api | Stack: Python | Repo: ranker

## Shared resources
### offers
Status: build | Owner: ranker
- Type: dataset
- Schema: offer_id (string, required), user_id (string, required), clicked (boolean, required)
- Update frequency: hourly
- PII: no
- Used by: ranker fit-ranker

### models
Status: build | Owner: ranker
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout
- Used by: ranker fit-ranker; ranker holdout

### explanations
Status: build | Owner: ranker
- Type: vectorStore
- Embedding: text-embedding-3-small
- Chunking: 512 tokens, 64 overlap
- Top k: 8
- Used by: ranker writer

## Relations
- shop-api POST /rank -> ranker POST /score
- ranker fit-ranker -> offers
- ranker fit-ranker -> models
- ranker holdout -> models
- ranker writer -> explanations

## Contracts
### shop-api POST /rank -> ranker POST /score
- Protocol: HTTP/JSON
- Mode: sync
- Timeout: 80 ms
- On failure: devolve a lista sem rank
- Input: user_id (string, required), offer_ids (string[], required)
- Output: ranked_ids (string[], required)
- Errors:
  - 400: pedido inválido
- Authentication: API key
- Serving: online
- SLA: 80 ms
- Fallback: devolver a lista sem rank

### ranker fit-ranker -> offers
- Protocol: SQL
- On failure: aborta o treino e avisa
- Type: dataset
- Schema: offer_id (string, required), user_id (string, required), clicked (boolean, required)
- Update frequency: hourly
- PII: no

### ranker fit-ranker -> models
- Protocol: MLflow
- On failure: mantém a versão em produção
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout

### ranker holdout -> models
- Protocol: MLflow
- On failure: não promove
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout

### ranker writer -> explanations
- Protocol: HTTP
- On failure: explica sem recuperar trechos
- Type: vectorStore
- Embedding: text-embedding-3-small
- Chunking: 512 tokens, 64 overlap
- Top k: 8
