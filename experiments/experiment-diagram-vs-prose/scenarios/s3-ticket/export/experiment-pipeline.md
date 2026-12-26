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

