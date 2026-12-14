import { create } from "zustand";
import { devtools } from "zustand/middleware";
import {
  addToFeed,
  type ConnectionState,
  type FeedItem,
  type LiveEvent,
  pruneFeed,
} from "./live-model";

// =============================================================================
// WHAT LIVES HERE
// =============================================================================
// Like lib/store.ts, this holds only what exists in the browser: the state of
// this tab's live connection, and the events that came through it while the
// tab was open. It is a log of what was seen, not a copy of the database: the
// numbers on the page still come from SurrealDB, read again after each event.
// =============================================================================

interface LiveUpdatesState {
  connection: ConnectionState;
  /** Newest first. */
  feed: FeedItem[];

  setConnection: (connection: ConnectionState) => void;
  receive: (event: LiveEvent) => void;
  /** Drops "arriving" lines whose result never came. */
  prune: (nowMs: number) => void;
}

export const useLiveUpdates = create<LiveUpdatesState>()(
  devtools(
    (set, get) => ({
      connection: "connecting",
      feed: [],

      setConnection: (connection) => {
        if (get().connection !== connection) set({ connection });
      },
      receive: (event) => set({ feed: addToFeed(get().feed, event) }),
      prune: (nowMs) => {
        const feed = pruneFeed(get().feed, nowMs);
        if (feed !== get().feed) set({ feed });
      },
    }),
    { name: "LiveUpdates" },
  ),
);
