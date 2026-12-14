import { RecordId, StringRecordId } from "surrealdb";
import type { ConversationStore, NewConversation } from "../domain.ts";
import { newRecordKey, type Surreal } from "./client.ts";

export function createConversationStore(db: Surreal): ConversationStore {
  return {
    async save(
      { fruitId, messages, llm, topScore, poolMeanScore, ...summary }:
        NewConversation,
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
          },
          messages,
        },
      );
      return `conversation:${key}`;
    },
  };
}
