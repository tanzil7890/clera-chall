import { test } from "node:test";
import assert from "node:assert/strict";
import {
  createLiveHub,
  type HubMessage,
  type HubTimers,
  type LiveSource,
  type SourceHandlers,
} from "./live-hub.ts";

// -----------------------------------------------------------------------------
// a clock and a database connection the test controls
// -----------------------------------------------------------------------------

class FakeTimers implements HubTimers {
  now = 0;
  private next = 1;
  private pending = new Map<number, { at: number; run: () => void }>();

  set(run: () => void, ms: number): unknown {
    const handle = this.next++;
    this.pending.set(handle, { at: this.now + ms, run });
    return handle;
  }

  clear(handle: unknown): void {
    this.pending.delete(handle as number);
  }

  /** Moves time forward, running what falls due, in order. */
  advance(ms: number): void {
    const end = this.now + ms;
    for (;;) {
      const due = [...this.pending.entries()]
        .filter(([, timer]) => timer.at <= end)
        .sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      this.pending.delete(due[0]);
      this.now = due[1].at;
      due[1].run();
    }
    this.now = end;
  }

  get waiting(): number {
    return this.pending.size;
  }
}

interface Attempt {
  handlers: SourceHandlers<string>;
  closed: boolean;
  /** The connection is up. */
  succeed(): void;
  /** It could not be set up. */
  fail(reason: string): void;
}

function harness(options: { maxListeners?: number } = {}) {
  const timers = new FakeTimers();
  const attempts: Attempt[] = [];
  const log: string[] = [];
  const hub = createLiveHub<string>({
    open: (handlers) =>
      new Promise<LiveSource>((resolve, reject) => {
        const attempt: Attempt = {
          handlers,
          closed: false,
          succeed: () =>
            resolve({
              close: async () => {
                attempt.closed = true;
              },
            }),
          fail: (reason) => reject(new Error(reason)),
        };
        attempts.push(attempt);
      }),
    retryDelaysMs: [100, 200, 400],
    idleCloseMs: 1_000,
    maxListeners: options.maxListeners,
    timers,
    log: (line) => log.push(line),
  });
  return { hub, timers, attempts, log };
}

/** Lets the promise callbacks of an attempt run. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

function viewer(hub: ReturnType<typeof harness>["hub"]) {
  const seen: HubMessage<string>[] = [];
  const stop = hub.subscribe((message) => seen.push(message));
  assert.ok(stop, "the hub is not full");
  const words = () =>
    seen.map((m) => m.type === "status" ? m.status : `change:${m.event}`);
  return { seen, stop, words };
}

// -----------------------------------------------------------------------------
// opening and closing
// -----------------------------------------------------------------------------

test("nothing is opened until somebody watches", () => {
  const { hub, attempts } = harness();
  assert.deepEqual(hub.snapshot(), { status: "idle", listeners: 0 });
  assert.equal(attempts.length, 0);
});

test("the first viewer opens the connection and is told connecting, then live", async () => {
  const { hub, attempts } = harness();
  const a = viewer(hub);
  assert.equal(attempts.length, 1);
  assert.deepEqual(a.words(), ["connecting"]);

  attempts[0].succeed();
  await settle();
  assert.deepEqual(a.words(), ["connecting", "live"]);
  assert.deepEqual(hub.snapshot(), { status: "live", listeners: 1 });
});

test("a second viewer shares the connection and is told where things stand", async () => {
  const { hub, attempts } = harness();
  viewer(hub);
  attempts[0].succeed();
  await settle();

  const b = viewer(hub);
  assert.equal(attempts.length, 1, "no second connection");
  assert.deepEqual(b.words(), ["live"]);
});

test("a change reaches every viewer", async () => {
  const { hub, attempts } = harness();
  const a = viewer(hub);
  const b = viewer(hub);
  attempts[0].succeed();
  await settle();

  attempts[0].handlers.onEvent("pear");
  assert.equal(a.words().at(-1), "change:pear");
  assert.equal(b.words().at(-1), "change:pear");
});

test("a viewer that left hears nothing more; leaving twice is harmless", async () => {
  const { hub, attempts } = harness();
  const a = viewer(hub);
  const b = viewer(hub);
  attempts[0].succeed();
  await settle();

  a.stop();
  a.stop();
  attempts[0].handlers.onEvent("x");
  assert.deepEqual(a.words(), ["connecting", "live"]);
  assert.equal(b.words().at(-1), "change:x");
  assert.equal(hub.snapshot().listeners, 1);
});

test("one viewer that throws does not stop the others", async () => {
  const { hub, attempts } = harness();
  hub.subscribe(() => {
    throw new Error("stream already closed");
  });
  const b = viewer(hub);
  attempts[0].succeed();
  await settle();
  attempts[0].handlers.onEvent("x");
  assert.equal(b.words().at(-1), "change:x");
});

test("the connection outlives the last viewer for a moment, then closes", async () => {
  const { hub, attempts, timers } = harness();
  const a = viewer(hub);
  attempts[0].succeed();
  await settle();

  a.stop();
  timers.advance(999);
  assert.equal(attempts[0].closed, false);
  assert.equal(hub.snapshot().status, "live");

  timers.advance(1);
  assert.equal(attempts[0].closed, true);
  assert.deepEqual(hub.snapshot(), { status: "idle", listeners: 0 });
});

test("a viewer that comes back in time keeps the same connection", async () => {
  const { hub, attempts, timers } = harness();
  const a = viewer(hub);
  attempts[0].succeed();
  await settle();

  a.stop();
  timers.advance(500);
  const b = viewer(hub);
  timers.advance(5_000);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].closed, false);
  assert.deepEqual(b.words(), ["live"]);
});

test("after closing for lack of viewers, the next viewer opens a new connection", async () => {
  const { hub, attempts, timers } = harness();
  viewer(hub).stop();
  attempts[0].succeed();
  await settle();
  timers.advance(1_000);
  assert.equal(hub.snapshot().status, "idle");

  const b = viewer(hub);
  assert.equal(attempts.length, 2);
  assert.deepEqual(b.words(), ["connecting"]);
});

test("a full hub turns the next viewer away", () => {
  const { hub } = harness({ maxListeners: 2 });
  viewer(hub);
  viewer(hub);
  assert.equal(hub.subscribe(() => {}), null);
  assert.equal(hub.snapshot().listeners, 2);
});

// -----------------------------------------------------------------------------
// losing the database
// -----------------------------------------------------------------------------

test("a connection that cannot be opened is tried again with growing pauses", async () => {
  const { hub, attempts, timers } = harness();
  const a = viewer(hub);

  attempts[0].fail("refused");
  await settle();
  assert.deepEqual(a.words(), ["connecting", "down"]);

  timers.advance(99);
  assert.equal(attempts.length, 1);
  timers.advance(1);
  assert.equal(attempts.length, 2, "first retry after 100 ms");

  attempts[1].fail("refused");
  await settle();
  timers.advance(199);
  assert.equal(attempts.length, 2);
  timers.advance(1);
  assert.equal(attempts.length, 3, "second retry after 200 ms");

  attempts[2].fail("refused");
  await settle();
  timers.advance(400);
  assert.equal(attempts.length, 4);

  // The last pause repeats.
  attempts[3].fail("refused");
  await settle();
  timers.advance(400);
  assert.equal(attempts.length, 5);

  // Down the whole time: no flicker between "down" and "connecting".
  assert.deepEqual(a.words(), ["connecting", "down"]);
  assert.equal(hub.snapshot().status, "down");
});

test("once it works again everybody is told, and the pauses start over", async () => {
  const { hub, attempts, timers } = harness();
  const a = viewer(hub);
  attempts[0].fail("refused");
  await settle();
  timers.advance(100);
  attempts[1].fail("refused");
  await settle();
  timers.advance(200);

  attempts[2].succeed();
  await settle();
  assert.deepEqual(a.words(), ["connecting", "down", "live"]);

  // Lost again: the first pause, not the third.
  attempts[2].handlers.onClosed("lost");
  timers.advance(100);
  assert.equal(attempts.length, 4);
});

test("a connection lost while live is closed, reported, and opened again", async () => {
  const { hub, attempts, timers } = harness();
  const a = viewer(hub);
  attempts[0].succeed();
  await settle();

  attempts[0].handlers.onClosed("the connection to SurrealDB was lost");
  assert.equal(attempts[0].closed, true, "the dead connection is let go of");
  assert.deepEqual(a.words(), ["connecting", "live", "down"]);

  timers.advance(100);
  attempts[1].succeed();
  await settle();
  assert.deepEqual(a.words(), ["connecting", "live", "down", "live"]);

  attempts[1].handlers.onEvent("after");
  assert.equal(a.words().at(-1), "change:after");
});

test("a lost connection is a leftover: what it still says is ignored", async () => {
  const { hub, attempts, timers } = harness();
  const a = viewer(hub);
  attempts[0].succeed();
  await settle();
  attempts[0].handlers.onClosed("lost");
  const before = a.words().length;

  attempts[0].handlers.onEvent("ghost");
  attempts[0].handlers.onClosed("lost again");
  assert.equal(a.words().length, before);
  timers.advance(100);
  assert.equal(attempts.length, 2, "one retry, not two");
});

test("an outage is logged once, and so is the recovery", async () => {
  const { hub, attempts, timers, log } = harness();
  viewer(hub);
  attempts[0].fail("refused");
  await settle();
  timers.advance(100);
  attempts[1].fail("refused");
  await settle();
  timers.advance(200);
  attempts[2].succeed();
  await settle();
  assert.deepEqual(log, [
    "not watching SurrealDB: refused",
    "watching SurrealDB again",
  ]);
});

test("a viewer that arrives during an outage is told so at once", async () => {
  const { hub, attempts } = harness();
  viewer(hub);
  attempts[0].fail("refused");
  await settle();
  assert.deepEqual(viewer(hub).words(), ["down"]);
});

test("when everybody leaves during an outage, the retries stop", async () => {
  const { hub, attempts, timers } = harness();
  const a = viewer(hub);
  attempts[0].fail("refused");
  await settle();
  a.stop();

  timers.advance(60_000);
  assert.equal(hub.snapshot().status, "idle");
  assert.equal(timers.waiting, 0, "no timer left behind");
  const settled = attempts.length;
  timers.advance(60_000);
  assert.equal(attempts.length, settled);
});

test("a connection that opens after everybody left is closed at once", async () => {
  const { hub, attempts, timers } = harness();
  viewer(hub).stop();
  timers.advance(1_000);
  assert.equal(hub.snapshot().status, "idle");

  attempts[0].succeed();
  await settle();
  assert.equal(attempts[0].closed, true);
  assert.equal(hub.snapshot().status, "idle");
});

test("an open function that throws at once counts as a failed attempt", async () => {
  const timers = new FakeTimers();
  let calls = 0;
  const hub = createLiveHub<string>({
    open: () => {
      calls++;
      throw new Error("Missing environment variable SURREAL_URL");
    },
    retryDelaysMs: [100],
    timers,
  });
  const seen: string[] = [];
  hub.subscribe((m) => seen.push(m.type === "status" ? m.status : "change"));
  await settle();
  assert.deepEqual(seen, ["connecting", "down"]);
  timers.advance(100);
  assert.equal(calls, 2);
});
