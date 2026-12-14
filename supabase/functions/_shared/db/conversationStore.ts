import { RecordId, StringRecordId } from "surrealdb";
import type { ConversationStore, NewConversation } from "../domain.ts";
import { newRecordKey, type Surreal } from "./client.ts";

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
      await db.query(
        `BEGIN TRANSACTION;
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
         COMMIT TRANSACTION;`,
        {
          id: new RecordId("conversation", key),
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
        },
      );
      return `conversation:${key}`;
    },
  };
}
