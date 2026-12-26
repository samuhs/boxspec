===== FILE: to-doc.md =====
# Class weights for churn
> Everything below is decided. Ask only about "Open decisions".

- Objective: See whether training the churn model with balanced class weights raises recall over the same model trained without weights.

## Hypothesis
Balanced class weights raise churn recall by more than 0.03 over the unweighted baseline.
- H0: The recall gap is at most 0.03.
- H1: The recall gap is greater than 0.03.
- Minimum effect of interest: 0.03 recall

## Premises
- One row is one customer-month.
  checagem: Count distinct customer and month pairs.
- Class weights are computed only from the training months.
  checagem: Weights do not use labels from the test months.

## Baseline & Current State
- gradient boosting without class weights
- Reference: recall 0.61

## Success Metrics & Goals
### Offline Metrics
- Primary: recall (higher)
- Secondary: precision (higher)
- Guardrail: retention offer cost (lower)

### Online/Business Metrics
- retention offer cost (lower)

## Experiment Stories
1. As a Data Scientist, I want to test train with balanced class weights vs baseline, so that recall melhora ≥ 0.03 recall
2. As a Data Scientist, I want to test promote the weighted model vs baseline, so that recall melhora ≥ 0.03 recall
3. As a Data Scientist, I want to test keep the unweighted model vs baseline, so that recall melhora ≥ 0.03 recall
4. As a Data Scientist, I want to test repeat with a tuned decision threshold vs baseline, so that recall melhora ≥ 0.03 recall

## Data Sources & Target Definition
- Source: Synthetic telecom churn snapshots
- Time window: January to December 2025
- Analysis unit: customer-month
- Target: customer cancels within the next 30 days

## Validation Strategy
- Split: temporal
- Leakage rules: Compute class weights only on the training months.
- Seeds: 1 to 5
- Repetitions: 5
- Resampling: rolling origin, 3 folds
- Confidence level: 95%

### Decision rule (pre-registered)
Recall gap entirely above +0.03
- confirma: Adopt weights: promote the weighted model (precision drop ≤ 0.02)
- refuta: Keep unweighted: keep the unweighted model
- inconclusivo: Tune threshold: repeat with a tuned decision threshold

## Implementation Decisions

## Risks, Constraints & Caveats
- Compute budget: two CPU hours

## Further Notes

===== FILE: experiment-pipeline.md =====
# Pipeline: Class weights for churn

### Experiment Stage 1

See whether training the churn model with balanced class weights raises recall over the same model trained without weights.

#### Phase 1

Baseline and variants.

#### Experiment 1

**title**: Unweighted model
**Goals**: gradient boosting without class weights
**Status**: not-implemented
**Blocked by**: —

#### Experiment 2

**title**: Balanced weights
**Goals**: train with balanced class weights. Check recall.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 3

**title**: Adopt weights
**Goals**: promote the weighted model. Check recall.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 4

**title**: Keep unweighted
**Goals**: keep the unweighted model. Check recall.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 5

**title**: Tune threshold
**Goals**: repeat with a tuned decision threshold. Check recall.
**Status**: not-implemented
**Blocked by**: E1

