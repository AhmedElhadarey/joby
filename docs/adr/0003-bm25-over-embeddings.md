# Deterministic BM25 for the pre-filter, not embeddings

The cost-control pipeline needs a cheap relevance filter between the crude
deterministic filters and expensive LLM analysis. We use BM25 keyword scoring
over titles, skills and requirements rather than vector similarity, so the
system needs one AI provider and no `pgvector`.

## Consequences

The filter is deterministic, which means a test can assert exactly which
Opportunities survive it — with embeddings, that stage can only be smoke-tested.
It also avoids a second vendor: Anthropic offers no embeddings endpoint, so an
Anthropic-based system would need OpenAI or Voyage purely for this stage.

The tradeoff is semantic recall. BM25 does not know that "K8s" and "Kubernetes"
are the same thing, so a synonym layer carries that weight, and it will be less
forgiving of unusual phrasing than a vector search would be. At this scale —
hundreds of Postings per run for one candidate — that is an acceptable trade.
The stage sits behind an interface, so swapping in embeddings later changes one
implementation and nothing else.
