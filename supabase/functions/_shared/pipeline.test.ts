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
import { partnerTemplateMessage, templateMessage } from "./llm/prompt.ts";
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
  const llm = {
    used: false,
    model: null,
    latencyMs: null,
    inputTokens: null,
    outputTokens: null,
    fallbackReason: "test",
  };
  const narrator: MatchNarrator = {
    narrate: (input) => {
      calls.push("narrator.narrate");
      return Promise.resolve({ message: templateMessage(input), llm });
    },
    notifyPartner: (input) => {
      calls.push("narrator.notifyPartner");
      return Promise.resolve({ message: partnerTemplateMessage(input), llm });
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
    "narrator.notifyPartner",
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

Deno.test("proposes the top N but takes the baseline over the whole pool", async () => {
  const { deps, saved } = harness([
    orange("fruit:wormy-1", true), // scores 0 for an apple that wants no worm
    orange("fruit:clean", false), // scores 1
    orange("fruit:wormy-2", true), // scores 0
  ]);
  deps.matchLimit = 1;
  const result = await processIncomingFruit("apple", deps);

  assertEquals(result.matches.map((match) => match.fruitId), ["fruit:clean"]);
  assertEquals(saved.edges, 1);
  assertEquals(result.meta.candidatesConsidered, 3);
  // (0 + 1 + 0) / 3
  assertEquals(result.meta.poolMeanScore, 0.3333);
  assertEquals(saved.conversation!.poolMeanScore, 0.3333);
  assertEquals(saved.conversation!.topScore, 1);
  assertEquals(
    saved.conversation!.messages[3].content,
    "Compared with 3 oranges (average compatibility 33%); proposing 1.",
  );
});

Deno.test("logs the conversation in order, ending with a result for each party", async () => {
  const { deps, saved } = harness([orange("fruit:clean", false)]);
  const result = await processIncomingFruit("apple", deps);
  const messages = saved.conversation!.messages;
  assertEquals(messages.map((message) => message.seq), [1, 2, 3, 4, 5, 6]);
  assertEquals(messages.map((message) => message.kind), [
    "attributes",
    "preferences",
    "stored",
    "matching",
    "result",
    "result",
  ]);
  // Only the matchmaker's messages are addressed to someone.
  assertEquals(messages.map((message) => message.recipientId), [
    undefined,
    undefined,
    undefined,
    undefined,
    "fruit:new",
    "fruit:clean",
  ]);
  assertEquals(messages[4].content, result.message);
  assertEquals(messages[5].content, result.partnerMessage!.message);
  assertEquals(saved.conversation!.topScore, 1);
});

Deno.test("tells the best partner as well, and only the best", async () => {
  const { deps, saved } = harness([
    orange("fruit:wormy", true),
    orange("fruit:clean", false),
  ]);
  const result = await processIncomingFruit("apple", deps);

  assertEquals(result.partnerMessage!.fruitId, "fruit:clean");
  assertEquals(
    result.partnerMessage!.message,
    "A new apple, fruit:new, has arrived and you are its best match, with a mutual compatibility of 100%. You had no particular wishes, and you fully meet 1 of 1 of its wishes.",
  );
  assertEquals(saved.conversation!.partner, {
    fruitId: "fruit:clean",
    llm: result.partnerMessage!.llm,
  });
  // The arriving fruit's own message and usage are unchanged by this.
  assertEquals(result.message.includes("fruit:clean"), true);
  assertEquals(saved.conversation!.llm, result.llm);
});

Deno.test("a best score of 0 is not a match: nobody else is told", async () => {
  // The apple wants no worm; the only orange has one.
  const { deps, calls, saved } = harness([orange("fruit:wormy", true)]);
  const result = await processIncomingFruit("apple", deps);

  assertEquals(result.matches.map((match) => match.mutualScore), [0]);
  assertEquals(calls.includes("narrator.notifyPartner"), false);
  assertEquals(result.partnerMessage, null);
  assertEquals(saved.conversation!.partner, null);
  assertEquals(saved.conversation!.messages.length, 5);
});

Deno.test("the two messages are written at the same time, not one after the other", async () => {
  const { deps } = harness([orange("fruit:clean", false)]);
  const { narrate, notifyPartner } = deps.narrator;
  let partnerStarted!: () => void;
  const partnerHasStarted = new Promise<void>((resolve) => {
    partnerStarted = resolve;
  });
  // The first message cannot finish before the second has begun. Written one
  // after the other, this would never resolve and the test would fail.
  deps.narrator = {
    narrate: async (input) => {
      await partnerHasStarted;
      return narrate(input);
    },
    notifyPartner: (input) => {
      partnerStarted();
      return notifyPartner(input);
    },
  };
  const result = await processIncomingFruit("apple", deps);
  assertEquals(result.partnerMessage!.fruitId, "fruit:clean");
});

Deno.test("an empty pool is a valid outcome, not an error", async () => {
  const { deps, saved } = harness([]);
  const result = await processIncomingFruit("apple", deps);
  assertEquals(result.matches, []);
  assertEquals(saved.conversation!.matchCount, 0);
  assertEquals(saved.conversation!.topScore, null);
  assertEquals(saved.conversation!.poolMeanScore, null);
  assertEquals(result.meta.poolMeanScore, null);
  assertEquals(result.partnerMessage, null);
  assertEquals(saved.conversation!.partner, null);
  assertEquals(saved.conversation!.messages.length, 5);
  assertEquals(
    saved.conversation!.messages[3].content,
    "Compared with 0 oranges; proposing 0.",
  );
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
