-- 003_tell_both_parties — the best partner is told about the match too
--
-- The README's goal has two halves: match the fruits, and "communicate to
-- both parties that we've found them a match". Until now only the arriving
-- fruit was told. From here on the fruit it matched best with gets its own
-- message from the matchmaker.
--
-- Everything is optional: conversations and messages written before this
-- migration have none of it, and a fruit with no match has no partner.

-- Whom a matchmaker message is addressed to. Also what makes "everything
-- ever said to this fruit" a single indexed lookup.
DEFINE FIELD IF NOT EXISTS recipient ON message TYPE option<record<fruit>>;
DEFINE INDEX IF NOT EXISTS message_recipient_idx ON message FIELDS recipient;

-- The partner that was told, and how its message was produced (same shape
-- as conversation.llm, which stays the usage of the message to the arrival).
DEFINE FIELD IF NOT EXISTS partner                   ON conversation TYPE option<record<fruit>>;
DEFINE FIELD IF NOT EXISTS partnerLlm                ON conversation TYPE option<object>;
DEFINE FIELD IF NOT EXISTS partnerLlm.used           ON conversation TYPE option<bool>;
DEFINE FIELD IF NOT EXISTS partnerLlm.model          ON conversation TYPE option<string>;
DEFINE FIELD IF NOT EXISTS partnerLlm.latencyMs      ON conversation TYPE option<int>;
DEFINE FIELD IF NOT EXISTS partnerLlm.inputTokens    ON conversation TYPE option<int>;
DEFINE FIELD IF NOT EXISTS partnerLlm.outputTokens   ON conversation TYPE option<int>;
DEFINE FIELD IF NOT EXISTS partnerLlm.fallbackReason ON conversation TYPE option<string>;
