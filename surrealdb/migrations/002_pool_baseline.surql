-- 002_pool_baseline — the "random pairing" baseline of a conversation
--
-- poolMeanScore is the mean mutual score over ALL candidates the incoming
-- fruit was compared with, not only the proposed top N. The dashboard shows
-- the best match against it: without a baseline, "95% of fruits get a great
-- match" could simply mean that every pairing scores high.
--
-- option<...>: conversations written before this migration have no value,
-- and an empty pool has no mean.
DEFINE FIELD IF NOT EXISTS poolMeanScore ON conversation TYPE option<number>
  ASSERT $value = NONE OR ($value >= 0 AND $value <= 1);
