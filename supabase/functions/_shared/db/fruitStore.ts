import { RecordId } from "surrealdb";
import type { Fruit, FruitPreferences, FruitType } from "../generateFruit.ts";
import type { FruitStore, NewFruit, StoredFruit } from "../domain.ts";
import { newRecordKey, type Surreal } from "./client.ts";

/**
 * Shapes a fruit for the schema in surrealdb/migrations/001_init.surql.
 * The only transformation: a single shineFactor preference becomes a
 * one-element array, so the column has one shape.
 */
export function toFruitContent({ fruit, communication, source }: NewFruit) {
  const { shineFactor, ...otherPreferences } = fruit.preferences;
  const preferences: FruitPreferences = { ...otherPreferences };
  if (shineFactor !== undefined) {
    preferences.shineFactor = Array.isArray(shineFactor)
      ? shineFactor
      : [shineFactor];
  }
  return {
    type: fruit.type,
    source,
    attributes: { ...fruit.attributes },
    preferences,
    communication,
  } satisfies Fruit & Record<string, unknown>;
}

export function createFruitStore(db: Surreal): FruitStore {
  return {
    async save(input: NewFruit): Promise<StoredFruit> {
      const [created] = await db
        .query<[StoredFruit]>("CREATE ONLY $id CONTENT $content", {
          id: new RecordId("fruit", newRecordKey(input.fruit.type)),
          content: toFruitContent(input),
        })
        .json();
      return created;
    },

    async listByType(type: FruitType): Promise<StoredFruit[]> {
      // A fruit that is half of a pear has left the pool: it is not proposed
      // to anyone any more. OMIT keeps the rows the shape of a StoredFruit.
      const [fruits] = await db
        .query<[StoredFruit[]]>(
          "SELECT * OMIT pairedWith, pairedAt FROM fruit WHERE type = $type AND pairedWith = NONE",
          { type },
        )
        .json();
      return fruits;
    },
  };
}
