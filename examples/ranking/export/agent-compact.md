# Offer ranking
> Everything below is decided. For Open decisions, follow the policy at the end.

- Objective: ordenar ofertas para cada visita, com treino, avaliação e monitoramento
- Business note: o ranker próprio é a fonte da ordem; a loja só pede a lista

## Systems

### shop-api
Status: build | Kind: api | Stack: TypeScript | Repo: shop-api

#### Build
- **POST /rank** | Protocol: HTTP | Auth: Bearer JWT | Relations: ranker POST /score
  - Input: user_id (string, required); offer_ids (string[], required)
  - Output: ranked_ids (string[], required)
  - Errors: 502 (ranker fora do ar)
  - Example: `POST /rank` `{"user_id":"user-1","offer_ids":"abc"}` -> `{"ranked_ids":"abc"}`
  - Scenarios:
    - Given auth Bearer JWT, When POST /rank, Then ranked_ids
    - Given ranker fora do ar, When POST /rank, Then 502

### ranker
Status: build | Kind: api | Stack: Python | Repo: ranker

#### Build
- **POST /score** | Protocol: HTTP | Auth: API key | Serving: online | SLA: 80 ms | Fallback: devolver a lista sem rank | Relations: offer-ranker
  - Input: user_id (string, required); offer_ids (string[], required)
  - Output: ranked_ids (string[], required)
  - Errors: 400 (pedido inválido)
  - Example: `POST /score` `{"user_id":"user-1","offer_ids":"abc"}` -> `{"ranked_ids":"abc"}`
  - Scenarios:
    - Given auth API key, When POST /score, Then ranked_ids
    - Given pedido inválido, When POST /score, Then 400
- **offer-ranker** | Type: model | Task: ordenar ofertas | Model type: own | Version: 2026-12-01 | Latency: 80 ms | Target cost: 0.002 USD
  - Input: user_id (string, required); offer_ids (string[], required)
  - Output: ranked_ids (string[], required)
  - Business note: usa só features já calculadas
- **fit-ranker** | Type: training | Trigger: nightly | Input data: offers and clicks | Output artifact: offer-ranker | Relations: offers; models
- **holdout** | Type: evaluation | Metric: NDCG@10 | Promotion threshold: 0.35 | Evaluation set: offers-holdout-2026-12 | Relations: offer-ranker; models
- **ranker-drift** | Type: monitoring | Measures: prediction-drift | Threshold: 0.1 | Action: retrain | Relations: POST /score
- **writer** | Type: llm | Model: gpt-4.1 | Parameters: temperature 0.2 | Relations: rank-explain; explanations
- **rank-explain** | Type: prompt | Version: 3

## Shared resources
### offers
Status: build | Owner: ranker
**offers** | Type: dataset | Update frequency: hourly | PII: no | Used by: ranker fit-ranker
  - Schema: offer_id (string, required); user_id (string, required); clicked (boolean, required)

### models
Status: build | Owner: ranker
**models** | Type: modelRegistry | Stages: staging; production | Promotion rule: NDCG@10 >= 0.35 on the fixed holdout | Used by: ranker fit-ranker; ranker holdout

### explanations
Status: build | Owner: ranker
**explanations** | Type: vectorStore | Embedding: text-embedding-3-small | Chunking: 512 tokens, 64 overlap | Top k: 8 | Used by: ranker writer

## Integrations
- **shop-api POST /rank -> ranker POST /score** | Protocol: HTTP/JSON | Mode: sync | Timeout: 80 ms | On failure: devolve a lista sem rank | Contract: see `ranker POST /score` above (do not duplicate)
  - Scenarios:
    - ranker no ar: lista ordenada
    - ranker fora do ar: lista sem rank
- **ranker fit-ranker -> offers** | Protocol: SQL | On failure: aborta o treino e avisa | Contract: see `offers` above (do not duplicate)
- **ranker fit-ranker -> models** | Protocol: MLflow | On failure: mantém a versão em produção | Contract: see `models` above (do not duplicate)
- **ranker holdout -> models** | Protocol: MLflow | On failure: não promove | Contract: see `models` above (do not duplicate)
- **ranker writer -> explanations** | Protocol: HTTP | On failure: explica sem recuperar trechos | Contract: see `explanations` above (do not duplicate)
