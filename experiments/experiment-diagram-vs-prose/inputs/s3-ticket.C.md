===== FILE: to-doc.md =====
# Sentence embeddings for ticket routing
> Everything below is decided. Ask only about "Open decisions".

- Objective: See whether replacing bag-of-words features with sentence embeddings raises macro F1 of support ticket routing.

## Hypothesis
Sentence embeddings raise macro F1 by more than 0.02 over the bag-of-words baseline.
- H0: The macro F1 gap is at most 0.02.
- H1: The macro F1 gap is greater than 0.02.
- Minimum effect of interest: 0.02 macro F1

## Premises
- One row is one ticket.
  checagem: Count distinct ticket ids.
- Tickets from the same customer stay in the same fold.
  checagem: No customer id appears in both train and test of a fold.

## Baseline & Current State
- logistic regression on TF-IDF bag-of-words
- Reference: macro F1 0.74

## Success Metrics & Goals
### Offline Metrics
- Primary: macro F1 (higher)
- Secondary: accuracy (higher)
- Guardrail: p95 inference latency (lower)

### Online/Business Metrics
- p95 inference latency (lower)

## Experiment Stories
1. As a Data Scientist, I want to test replace TF-IDF with frozen sentence embeddings vs baseline, so that macro F1 melhora ≥ 0.02 macro F1
2. As a Data Scientist, I want to test promote the embedding model vs baseline, so that macro F1 melhora ≥ 0.02 macro F1
3. As a Data Scientist, I want to test keep the TF-IDF model vs baseline, so that macro F1 melhora ≥ 0.02 macro F1
4. As a Data Scientist, I want to test repeat with more labeled tickets vs baseline, so that macro F1 melhora ≥ 0.02 macro F1

## Data Sources & Target Definition
- Source: Synthetic support ticket archive
- Time window: March to August 2026
- Analysis unit: ticket
- Target: routing queue, 12 classes

## Validation Strategy
- Split: group
- Leakage rules: Group folds by customer id; fit the vectorizer only on training folds.
- Seeds: 100 to 109
- Repetitions: 10
- Resampling: GroupKFold by customer, 5 folds
- Confidence level: 95%

### Decision rule (pre-registered)
Macro F1 gap entirely above +0.02
- confirma: Adopt embeddings: promote the embedding model (p95 latency ≤ 150 ms)
- refuta: Keep bag of words: keep the TF-IDF model
- inconclusivo: Label more tickets: repeat with more labeled tickets

## Implementation Decisions

## Risks, Constraints & Caveats
- Compute budget: six CPU hours

## Further Notes

===== FILE: experiment-pipeline.md =====
# Pipeline: Sentence embeddings for ticket routing

### Experiment Stage 1

See whether replacing bag-of-words features with sentence embeddings raises macro F1 of support ticket routing.

#### Phase 1

Baseline and variants.

#### Experiment 1

**title**: Bag of words
**Goals**: logistic regression on TF-IDF bag-of-words
**Status**: not-implemented
**Blocked by**: —

#### Experiment 2

**title**: Sentence embeddings
**Goals**: replace TF-IDF with frozen sentence embeddings. Check macro F1.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 3

**title**: Adopt embeddings
**Goals**: promote the embedding model. Check macro F1.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 4

**title**: Keep bag of words
**Goals**: keep the TF-IDF model. Check macro F1.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 5

**title**: Label more tickets
**Goals**: repeat with more labeled tickets. Check macro F1.
**Status**: not-implemented
**Blocked by**: E1

