import { assertEquals, assertRejects } from "std/assert";
import type { Fruit, FruitType } from "./generateFruit.ts";
import type {
  ConversationStore,
  FruitStore,
  MatchNarrator,
  MatchStore,
  NewConversation,
  StoredFruit,
} from "./domain.ts";
import { templateMessage } from "./llm/prompt.ts";
import { type PipelineDeps, processIncomingFruit } from "./pipeline.ts";

const apple: Fruit = {
  type: "apple",
  attributes: {
    size: 7,
    weight: 180,
    hasStem: true,
    hasLeaf: false,
    hasWorm: false,
    shineFactor: "shiny",
    hasChemicals: false,
  },
  preferences: { hasWorm: false },
};

const orange = (id: string, hasWorm: boolean): StoredFruit => ({
  id,
  type: "orange",
  attributes: { ...apple.attributes, hasWorm },
  preferences: {},
  source: "seed",
  communication: {
    attributes: "I am an orange.",
    preferences: "Anything goes.",
  },
  createdAt: "2026-01-01T00:00:00Z",
});

/** In-memory fakes for every port, recording what the pipeline did. */
function harness(pool: StoredFruit[]) {
  const calls: string[] = [];
  const saved = {
    edges: 0,
    conversation: undefined as NewConversation | undefined,
  };

  const fruits: FruitStore = {
    save: ({ fruit, communication, source }) => {
      calls.push("fruits.save");
      return Promise.resolve({
        ...fruit,
        id: "fruit:new",
        source,
        communication,
        createdAt: "2026-01-02T00:00:00Z",
      });
    },
    listByType: (type: FruitType) => {
      calls.push(`fruits.listByType(${type})`);
      return Promise.resolve(pool.filter((fruit) => fruit.type === type));
    },
  };
  const matches: MatchStore = {
    saveAll: (_incoming, ranked) => {
      calls.push("matches.saveAll");
      saved.edges = ranked.length;
      return Promise.resolve();
    },
  };
  const conversations: ConversationStore = {
    save: (conversation) => {
      calls.push("conversations.save");
      saved.conversation = conversation;
      return Promise.resolve("conversation:test");
    },
  };
  const narrator: MatchNarrator = {
    narrate: (input) => {
      calls.push("narrator.narrate");
      return Promise.resolve({
        message: templateMessage(input),
        llm: {
          used: false,
          model: null,
          latencyMs: null,
          inputTokens: null,
          outputTokens: null,
          fallbackReason: "test",
        },
      });
    },
  };
  const deps: PipelineDeps = {
    fruits,
    matches,
    conversations,
    narrator,
    matchLimit: 5,
    generate: () => apple,
  };
  return { deps, calls, saved };
}

Deno.test("runs the five steps in order and returns the full result", async () => {
  const { deps, calls, saved } = harness([
    orange("fruit:wormy", true),
    orange("fruit:clean", false),
  ]);
  const result = await processIncomingFruit("apple", deps);

  assertEquals(calls, [
    "fruits.save",
    "fruits.listByType(orange)",
    "matches.saveAll",
    "narrator.narrate",
    "conversations.save",
  ]);
  assertEquals(result.fruit.id, "fruit:new");
  assertEquals(result.conversationId, "conversation:test");
  assertEquals(result.matches.map((match) => match.fruitId), [
    "fruit:clean",
    "fruit:wormy",
  ]);
  assertEquals(result.matches[0].mutualScore, 1);
  assertEquals(result.meta.candidatesConsidered, 2);
  assertEquals(saved.edges, 2);
  assertEquals(typeof result.message, "string");
});

Deno.test("logs the conversation as five ordered messages ending with the result", async () => {
  const { deps, saved } = harness([orange("fruit:clean", false)]);
  const result = await processIncomingFruit("apple", deps);
  const messages = saved.conversation!.messages;
  assertEquals(messages.map((message) => message.seq), [1, 2, 3, 4, 5]);
  assertEquals(messages.map((message) => message.kind), [
    "attributes",
    "preferences",
    "stored",
    "matching",
    "result",
  ]);
  assertEquals(messages[4].content, result.message);
  assertEquals(saved.conversation!.topScore, 1);
});

Deno.test("an empty pool is a valid outcome, not an error", async () => {
  const { deps, saved } = harness([]);
  const result = await processIncomingFruit("apple", deps);
  assertEquals(result.matches, []);
  assertEquals(saved.conversation!.matchCount, 0);
  assertEquals(saved.conversation!.topScore, null);
});

Deno.test("a storage failure propagates so the handler can return 500", async () => {
  const { deps } = harness([]);
  deps.fruits.save = () => Promise.reject(new Error("db down"));
  await assertRejects(
    () => processIncomingFruit("apple", deps),
    Error,
    "db down",
  );
});
