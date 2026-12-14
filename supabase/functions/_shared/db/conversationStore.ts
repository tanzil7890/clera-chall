import { RecordId, StringRecordId } from "surrealdb";
import type { ConversationStore, NewConversation } from "../domain.ts";
import { newRecordKey, type Surreal } from "./client.ts";

/** How many times the transaction is run before a write conflict is given up on. */
export const SAVE_ATTEMPTS = 4;

/**
 * SurrealDB's answer when two transactions write the same record at the same
 * moment: one commits, the other is told "This transaction can be retried".
 */
export function isWriteConflict(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return message.includes("Transaction conflict") ||
    message.includes("can be retried");
}

/**
 * Runs `write` again while SurrealDB asks for it. Anything else that goes
 * wrong, and a conflict on the last attempt, is thrown as it is.
 */
export async function retryOnWriteConflict<T>(
  write: () => Promise<T>,
  attempts: number = SAVE_ATTEMPTS,
): Promise<T> {
  for (let attempt = 1;; attempt++) {
    try {
      return await write();
    } catch (error) {
      if (attempt >= attempts || !isWriteConflict(error)) throw error;
    }
  }
}

export function createConversationStore(db: Surreal): ConversationStore {
  return {
    async save(
      {
        fruitId,
        messages,
        llm,
        partner,
        topScore,
        poolMeanScore,
        ...summary
      }: NewConversation,
    ): Promise<string> {
      const key = newRecordKey("conv");
      // The schema uses option<...> for "not available", which is NONE in
      // SurrealDB and `undefined` in the SDK — so nulls are dropped here.
      const withoutNulls = (record: object) =>
        Object.fromEntries(
          Object.entries(record).filter(([, value]) => value !== null),
        );

      // One round trip, all-or-nothing: a conversation never exists without its messages.
      //
      // Two fruits that arrive at the same moment and are each other's best
      // match both mark the same edge as told. SurrealDB lets one transaction
      // through and asks the other to try again; the second time it finds
      // the edge marked (`toldAt = NONE` no longer matches) and only stores
      // its own conversation. Nothing was written by the attempt that lost,
      // so the same conversation id is used again.
      const query = `BEGIN TRANSACTION;
         CREATE $id CONTENT $conversation;
         FOR $message IN $messages {
           CREATE message CONTENT {
             conversation: $id,
             seq: $message.seq,
             role: $message.role,
             kind: $message.kind,
             content: $message.content,
             recipient: $message.recipient,
           };
         };
         -- Both fruits have now been told about this pair: from here on each
         -- of them can answer it. One of the two statements finds the edge,
         -- whichever of the fruits is the apple.
         IF $partner != NONE {
           LET $now = time::now();
           UPDATE matched_with SET toldAt = $now
             WHERE in = $fruit AND out = $partner AND toldAt = NONE RETURN NONE;
           UPDATE matched_with SET toldAt = $now
             WHERE in = $partner AND out = $fruit AND toldAt = NONE RETURN NONE;
         };
         COMMIT TRANSACTION;`;
      await retryOnWriteConflict(() =>
        db.query(query, {
          id: new RecordId("conversation", key),
          fruit: new StringRecordId(fruitId),
          // Absent when nobody else was told: the query then skips the edge.
          partner: partner ? new StringRecordId(partner.fruitId) : undefined,
          conversation: {
            ...summary,
            ...withoutNulls({ topScore, poolMeanScore }),
            llm: withoutNulls(llm),
            fruit: new StringRecordId(fruitId),
            ...(partner
              ? {
                partner: new StringRecordId(partner.fruitId),
                partnerLlm: withoutNulls(partner.llm),
              }
              : {}),
          },
          // A message without a recipient sends none: the field stays absent.
          messages: messages.map(({ recipientId, ...message }) => ({
            ...message,
            ...(recipientId
              ? { recipient: new StringRecordId(recipientId) }
              : {}),
          })),
        })
      );
      return `conversation:${key}`;
    },
  };
}
