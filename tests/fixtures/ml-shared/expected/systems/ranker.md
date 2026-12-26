# ranker
> Everything below is decided. Ask only about "Open decisions".

Status: build | Stack: Python

- Relations: offers; models

## Build
### offers
Status: build | Owner: ranker
- Type: dataset
- Schema: offer_id (string, required), user_id (string, required)
- Update frequency: hourly
- PII: no
- Used by: ranker

### models
Status: build | Owner: ranker
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout
- Used by: ranker

### explanations
Status: build | Owner: ranker
- Type: vectorStore
- Embedding: text-embedding-3-small
- Chunking: 512 tokens, 64 overlap
- Top k: 8

## Contracts
### ranker -> offers
- Protocol: SQL
- Type: dataset
- Schema: offer_id (string, required), user_id (string, required)
- Update frequency: hourly
- PII: no

### ranker -> models
- Type: modelRegistry
- Stages: staging; production
- Promotion rule: NDCG@10 >= 0.35 on the fixed holdout

## Open decisions
- ranker -> offers: failure behavior not defined
- ranker -> models: protocol not defined
- ranker -> models: failure behavior not defined
