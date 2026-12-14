-- 004_address_old_results — every matchmaker result names its reader
--
-- Since 003 a result is stored with the fruit it was written for. Results
-- from before that have no recipient, although each of them was written for
-- exactly one fruit: the one that arrived, the only party told at the time.
-- This fills that in, so "everything the matchmaker ever said to this fruit"
-- is one indexed lookup by recipient for old conversations too — which is
-- what the fruit's inbox on the dashboard reads.
--
-- Safe to run again: it only touches results that still have no recipient.
UPDATE message SET recipient = conversation.fruit
  WHERE kind = 'result' AND recipient = NONE
  RETURN NONE;
