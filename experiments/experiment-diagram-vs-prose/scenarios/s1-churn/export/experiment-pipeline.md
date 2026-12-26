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

