-- 005_accept_decline — both fruits can answer a match; a pear leaves the pool
--
-- Until now a match was a proposal and nothing more: both fruits were told,
-- and that was the end of it. From here on each of them can accept or decline.
-- When both accept, the two are a pear: they leave the pool and are no longer
-- proposed to anyone.
--
-- Everything is optional (see trap 6): edges and fruits written before this
-- migration simply have no answer yet.

-- When both fruits were told about this pair. Only such a pair can be answered:
-- the lower-ranked proposals were shown to the arriving fruit alone.
DEFINE FIELD IF NOT EXISTS toldAt ON matched_with TYPE option<datetime>;

-- What each side answered, and when.
DEFINE FIELD IF NOT EXISTS appleDecision   ON matched_with TYPE option<'accepted' | 'declined'>;
DEFINE FIELD IF NOT EXISTS orangeDecision  ON matched_with TYPE option<'accepted' | 'declined'>;
DEFINE FIELD IF NOT EXISTS appleDecidedAt  ON matched_with TYPE option<datetime>;
DEFINE FIELD IF NOT EXISTS orangeDecidedAt ON matched_with TYPE option<datetime>;

-- Absent while the pair is open.
--   paired     both accepted
--   declined   one of them said no
--   withdrawn  one of them became a pear with someone else first
DEFINE FIELD IF NOT EXISTS status   ON matched_with TYPE option<'paired' | 'declined' | 'withdrawn'>;
DEFINE FIELD IF NOT EXISTS closedAt ON matched_with TYPE option<datetime>;

DEFINE INDEX IF NOT EXISTS matched_with_told_idx ON matched_with FIELDS toldAt;

-- The other half of a pear. A fruit without it is in the pool.
-- UNIQUE is the guarantee that no fruit is claimed twice, whatever the
-- application does: the database refuses the second claim.
DEFINE FIELD IF NOT EXISTS pairedWith ON fruit TYPE option<record<fruit>>;
DEFINE FIELD IF NOT EXISTS pairedAt   ON fruit TYPE option<datetime>;
DEFINE INDEX IF NOT EXISTS fruit_paired_with_idx ON fruit FIELDS pairedWith UNIQUE;

-- Pairs both fruits were already told about (since 003) become answerable.
-- Safe to run again: it only touches edges that are not marked yet.
FOR $told IN (SELECT fruit, partner, createdAt FROM conversation WHERE partner != NONE) {
  UPDATE matched_with SET toldAt = $told.createdAt
    WHERE in = $told.fruit AND out = $told.partner AND toldAt = NONE RETURN NONE;
  UPDATE matched_with SET toldAt = $told.createdAt
    WHERE in = $told.partner AND out = $told.fruit AND toldAt = NONE RETURN NONE;
};
