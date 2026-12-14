/**
 * One watcher, many viewers.
 *
 * However many browser tabs are open, the server holds a single live
 * connection to the database and hands every change to all of them. The hub
 * opens that connection when the first viewer comes, keeps it alive (opening
 * it again with growing pauses when it is lost), and closes it a little after
 * the last viewer has gone.
 *
 * It knows nothing about SurrealDB or HTTP: the connection is a `LiveSource`
 * behind the `open` function it is given, and time comes from `timers`, so the
 * whole life cycle is unit-tested in live-hub.test.ts.
 */
import type { LiveStatus } from "./live-model.ts";

/** An open connection that reports changes until it is closed or lost. */
export interface LiveSource {
  close(): Promise<void>;
}

export interface SourceHandlers<E> {
  onEvent(event: E): void;
  /** The connection is gone for a reason of its own. Never called after close(). */
  onClosed(reason: string): void;
}

/** Resolves once changes are being reported; rejects when that cannot be set up. */
export type OpenSource<E> = (handlers: SourceHandlers<E>) => Promise<LiveSource>;

export type HubMessage<E> =
  | { type: "status"; status: LiveStatus }
  | { type: "change"; event: E };

export type HubListener<E> = (message: HubMessage<E>) => void;

export interface HubTimers {
  set(run: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface LiveHubOptions<E> {
  open: OpenSource<E>;
  /** Pause before the 1st, 2nd, … retry; the last one repeats. */
  retryDelaysMs?: readonly number[];
  /** How long the connection outlives the last viewer (page changes reconnect). */
  idleCloseMs?: number;
  maxListeners?: number;
  timers?: HubTimers;
  log?: (line: string) => void;
}

export interface LiveHubSnapshot {
  /** "idle": nobody is watching, so nothing is open. */
  status: LiveStatus | "idle";
  listeners: number;
}

export interface LiveHub<E> {
  /**
   * Starts delivering to `listener`; the first message is always the current
   * status. Returns how to stop, or null when the hub is full.
   */
  subscribe(listener: HubListener<E>): (() => void) | null;
  snapshot(): LiveHubSnapshot;
}

export const DEFAULT_RETRY_DELAYS_MS = [500, 1_000, 2_000, 5_000, 10_000] as const;
export const DEFAULT_IDLE_CLOSE_MS = 15_000;
export const DEFAULT_MAX_LISTENERS = 100;

const realTimers: HubTimers = {
  set: (run, ms) => {
    const handle = setTimeout(run, ms);
    // A pending retry must not keep a server from shutting down.
    (handle as { unref?: () => void }).unref?.();
    return handle;
  },
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const reasonOf = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause);

export function createLiveHub<E>(options: LiveHubOptions<E>): LiveHub<E> {
  const retryDelays = options.retryDelaysMs ?? DEFAULT_RETRY_DELAYS_MS;
  const idleCloseMs = options.idleCloseMs ?? DEFAULT_IDLE_CLOSE_MS;
  const maxListeners = options.maxListeners ?? DEFAULT_MAX_LISTENERS;
  const timers = options.timers ?? realTimers;
  const log = options.log ?? (() => {});

  const listeners = new Set<HubListener<E>>();
  let status: LiveStatus | "idle" = "idle";
  let source: LiveSource | null = null;
  /**
   * Every attempt, loss and stop takes a new number. A source reporting under
   * an older one is a leftover: its events and its closing are ignored.
   */
  let run = 0;
  let failures = 0;
  let retryTimer: unknown = null;
  let idleTimer: unknown = null;

  const deliver = (listener: HubListener<E>, message: HubMessage<E>) => {
    try {
      listener(message);
    } catch {
      // One broken viewer must not stop the others.
    }
  };

  const broadcast = (message: HubMessage<E>) => {
    for (const listener of [...listeners]) deliver(listener, message);
  };

  const setStatus = (next: LiveStatus) => {
    if (status === next) return;
    status = next;
    broadcast({ type: "status", status: next });
  };

  const lost = (reason: string) => {
    const dead = source;
    source = null;
    run++;
    if (dead) void dead.close().catch(() => undefined);
    // One line per outage, not one per retry.
    if (failures === 0) log(`not watching SurrealDB: ${reason}`);
    failures++;
    setStatus("down");
    const delay = retryDelays[Math.min(failures, retryDelays.length) - 1];
    retryTimer = timers.set(() => {
      retryTimer = null;
      attempt();
    }, delay);
  };

  const attempt = () => {
    const mine = ++run;
    // Only the very first attempt is "connecting"; while an outage lasts the
    // status stays "down" instead of flickering with every retry.
    if (status === "idle") setStatus("connecting");
    let opening: Promise<LiveSource>;
    try {
      opening = options.open({
        onEvent: (event) => {
          if (mine === run) broadcast({ type: "change", event });
        },
        onClosed: (reason) => {
          if (mine === run) lost(reason);
        },
      });
    } catch (cause) {
      opening = Promise.reject(cause);
    }
    opening.then(
      (opened) => {
        if (mine !== run) {
          // Stopped, or lost, while it was still opening.
          void opened.close().catch(() => undefined);
          return;
        }
        source = opened;
        if (failures > 0) log("watching SurrealDB again");
        failures = 0;
        setStatus("live");
      },
      (cause) => {
        if (mine === run) lost(reasonOf(cause));
      },
    );
  };

  const stop = () => {
    run++;
    if (retryTimer !== null) {
      timers.clear(retryTimer);
      retryTimer = null;
    }
    const open = source;
    source = null;
    failures = 0;
    status = "idle";
    if (open) void open.close().catch(() => undefined);
  };

  return {
    subscribe(listener) {
      if (listeners.size >= maxListeners) return null;
      listeners.add(listener);
      if (idleTimer !== null) {
        timers.clear(idleTimer);
        idleTimer = null;
      }
      if (status === "idle") attempt();
      else deliver(listener, { type: "status", status });

      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        listeners.delete(listener);
        if (listeners.size > 0 || idleTimer !== null) return;
        idleTimer = timers.set(() => {
          idleTimer = null;
          if (listeners.size === 0) stop();
        }, idleCloseMs);
      };
    },

    snapshot: () => ({ status, listeners: listeners.size }),
  };
}
