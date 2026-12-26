# Pipeline: Holiday features for demand forecasting

### Experiment Stage 1

See whether adding holiday and payday features lowers the forecast error of weekly store demand over the same model without those features.

#### Phase 1

Baseline and variants.

#### Experiment 1

**title**: No calendar features
**Goals**: gradient boosting with lag and price features only
**Status**: not-implemented
**Blocked by**: —

#### Experiment 2

**title**: Holiday features
**Goals**: add holiday indicator features. Check WAPE.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 3

**title**: Holiday and payday features
**Goals**: add holiday and payday indicator features. Check WAPE.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 4

**title**: Adopt calendar features
**Goals**: promote the best calendar-feature model. Check WAPE.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 5

**title**: Keep baseline
**Goals**: keep the model without calendar features. Check WAPE.
**Status**: not-implemented
**Blocked by**: E1

#### Experiment 6

**title**: Collect another season
**Goals**: repeat the comparison after one more season. Check WAPE.
**Status**: not-implemented
**Blocked by**: E1

