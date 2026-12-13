-- 001_init — matchmaking schema (SurrealDB 4.x)
--
-- Runs inside the namespace/database selected by surrealdb/setup.ts.
-- Every statement uses IF NOT EXISTS so a half-applied run can be repeated safely.
-- Never edit this file after it has been applied: add 002_*.surql instead.

-- ---------------------------------------------------------------------------
-- fruit: every apple and orange, seeded or generated
-- ---------------------------------------------------------------------------
DEFINE TABLE IF NOT EXISTS fruit SCHEMAFULL TYPE NORMAL
  COMMENT 'Apples and oranges with their attributes, preferences and own words';

DEFINE FIELD IF NOT EXISTS type   ON fruit TYPE 'apple' | 'orange';
DEFINE FIELD IF NOT EXISTS source ON fruit TYPE 'seed' | 'generated';

-- Attributes: every key is always present; NULL means "unknown".
DEFINE FIELD IF NOT EXISTS attributes              ON fruit TYPE object;
DEFINE FIELD IF NOT EXISTS attributes.size         ON fruit TYPE number | null;
DEFINE FIELD IF NOT EXISTS attributes.weight       ON fruit TYPE number | null;
DEFINE FIELD IF NOT EXISTS attributes.hasStem      ON fruit TYPE bool | null;
DEFINE FIELD IF NOT EXISTS attributes.hasLeaf      ON fruit TYPE bool | null;
DEFINE FIELD IF NOT EXISTS attributes.hasWorm      ON fruit TYPE bool | null;
DEFINE FIELD IF NOT EXISTS attributes.shineFactor  ON fruit TYPE 'dull' | 'neutral' | 'shiny' | 'extraShiny' | null;
DEFINE FIELD IF NOT EXISTS attributes.hasChemicals ON fruit TYPE bool | null;

-- Preferences: a key is present only when the fruit cares about it.
DEFINE FIELD IF NOT EXISTS preferences              ON fruit TYPE object;
DEFINE FIELD IF NOT EXISTS preferences.size         ON fruit TYPE option<object>;
DEFINE FIELD IF NOT EXISTS preferences.size.min     ON fruit TYPE option<number>;
DEFINE FIELD IF NOT EXISTS preferences.size.max     ON fruit TYPE option<number>;
DEFINE FIELD IF NOT EXISTS preferences.weight       ON fruit TYPE option<object>;
DEFINE FIELD IF NOT EXISTS preferences.weight.min   ON fruit TYPE option<number>;
DEFINE FIELD IF NOT EXISTS preferences.weight.max   ON fruit TYPE option<number>;
DEFINE FIELD IF NOT EXISTS preferences.hasStem      ON fruit TYPE option<bool>;
DEFINE FIELD IF NOT EXISTS preferences.hasLeaf      ON fruit TYPE option<bool>;
DEFINE FIELD IF NOT EXISTS preferences.hasWorm      ON fruit TYPE option<bool>;
DEFINE FIELD IF NOT EXISTS preferences.hasChemicals ON fruit TYPE option<bool>;
-- Stored as an array even when the fruit named a single value.
DEFINE FIELD IF NOT EXISTS preferences.shineFactor  ON fruit
  TYPE option<array<'dull' | 'neutral' | 'shiny' | 'extraShiny'>>;

-- What the fruit said (output of communicateAttributes / communicatePreferences).
DEFINE FIELD IF NOT EXISTS communication             ON fruit TYPE object;
DEFINE FIELD IF NOT EXISTS communication.attributes  ON fruit TYPE string;
DEFINE FIELD IF NOT EXISTS communication.preferences ON fruit TYPE string;

DEFINE FIELD IF NOT EXISTS createdAt ON fruit TYPE datetime DEFAULT time::now() READONLY;

DEFINE INDEX IF NOT EXISTS fruit_type_idx ON fruit FIELDS type;

-- ---------------------------------------------------------------------------
-- matched_with: graph edge, always apple -> orange
-- ---------------------------------------------------------------------------
DEFINE TABLE IF NOT EXISTS matched_with SCHEMAFULL TYPE RELATION IN fruit OUT fruit ENFORCED
  COMMENT 'Scored pairing. in = apple, out = orange';

DEFINE FIELD IF NOT EXISTS rank               ON matched_with TYPE int ASSERT $value >= 1;
DEFINE FIELD IF NOT EXISTS mutualScore        ON matched_with TYPE number ASSERT $value >= 0 AND $value <= 1;
DEFINE FIELD IF NOT EXISTS appleToOrangeScore ON matched_with TYPE number ASSERT $value >= 0 AND $value <= 1;
DEFINE FIELD IF NOT EXISTS orangeToAppleScore ON matched_with TYPE number ASSERT $value >= 0 AND $value <= 1;
DEFINE FIELD IF NOT EXISTS initiatedBy        ON matched_with TYPE 'apple' | 'orange';
DEFINE FIELD IF NOT EXISTS algorithmVersion   ON matched_with TYPE string;
-- Per-criterion explanation; shape owned by matching/score.ts, so kept flexible.
DEFINE FIELD IF NOT EXISTS breakdown          ON matched_with TYPE object FLEXIBLE;
DEFINE FIELD IF NOT EXISTS createdAt          ON matched_with TYPE datetime DEFAULT time::now() READONLY;

DEFINE INDEX IF NOT EXISTS matched_with_pair_idx  ON matched_with FIELDS in, out UNIQUE;
DEFINE INDEX IF NOT EXISTS matched_with_score_idx ON matched_with FIELDS mutualScore;

-- ---------------------------------------------------------------------------
-- conversation + message: the audit trail of one incoming fruit
-- ---------------------------------------------------------------------------
DEFINE TABLE IF NOT EXISTS conversation SCHEMAFULL TYPE NORMAL
  COMMENT 'One run of the incoming-fruit pipeline';

DEFINE FIELD IF NOT EXISTS fruit                ON conversation TYPE record<fruit>;
DEFINE FIELD IF NOT EXISTS candidatesConsidered ON conversation TYPE int;
DEFINE FIELD IF NOT EXISTS matchCount           ON conversation TYPE int;
DEFINE FIELD IF NOT EXISTS topScore             ON conversation TYPE option<number>;
DEFINE FIELD IF NOT EXISTS algorithmVersion     ON conversation TYPE string;
DEFINE FIELD IF NOT EXISTS durationMs           ON conversation TYPE int;
DEFINE FIELD IF NOT EXISTS llm                  ON conversation TYPE object;
DEFINE FIELD IF NOT EXISTS llm.used             ON conversation TYPE bool;
DEFINE FIELD IF NOT EXISTS llm.model            ON conversation TYPE option<string>;
DEFINE FIELD IF NOT EXISTS llm.latencyMs        ON conversation TYPE option<int>;
DEFINE FIELD IF NOT EXISTS llm.inputTokens      ON conversation TYPE option<int>;
DEFINE FIELD IF NOT EXISTS llm.outputTokens     ON conversation TYPE option<int>;
DEFINE FIELD IF NOT EXISTS llm.fallbackReason   ON conversation TYPE option<string>;
DEFINE FIELD IF NOT EXISTS createdAt            ON conversation TYPE datetime DEFAULT time::now() READONLY;

DEFINE INDEX IF NOT EXISTS conversation_fruit_idx ON conversation FIELDS fruit;

DEFINE TABLE IF NOT EXISTS message SCHEMAFULL TYPE NORMAL
  COMMENT 'Ordered entries of a conversation';

DEFINE FIELD IF NOT EXISTS conversation ON message TYPE record<conversation>;
DEFINE FIELD IF NOT EXISTS seq          ON message TYPE int ASSERT $value >= 1;
DEFINE FIELD IF NOT EXISTS role         ON message TYPE 'fruit' | 'system' | 'matchmaker';
DEFINE FIELD IF NOT EXISTS kind         ON message TYPE 'attributes' | 'preferences' | 'stored' | 'matching' | 'result';
DEFINE FIELD IF NOT EXISTS content      ON message TYPE string;
DEFINE FIELD IF NOT EXISTS createdAt    ON message TYPE datetime DEFAULT time::now() READONLY;

DEFINE INDEX IF NOT EXISTS message_order_idx ON message FIELDS conversation, seq UNIQUE;
