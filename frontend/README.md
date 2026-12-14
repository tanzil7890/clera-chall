# Matchmaking Dashboard - Frontend

The dashboard of the Apple & Orange Matchmaking System. It does three things:

1. **Conversations** — start a new conversation ("New apple" / "New orange") and watch it replayed step by step: what the fruit said, what the system did with it, and what the matchmaker (the LLM) answered, both to the fruit that arrived and to its best partner.
2. **Metrics** — numbers and charts, read from SurrealDB on every load, that show whether the matching is any good.
3. **Inboxes and answers** — every fruit has its own page (`/dashboard/fruits/<key>`), opened from its name anywhere on the dashboard: who it is, how often it was proposed, and everything the matchmaker ever wrote to it. On that page the fruit accepts or declines the matches it was told about; a yes from both makes a pear and takes the two out of the pool.

## Getting Started

The dashboard needs SurrealDB running and seeded, and, to start conversations, the edge functions. From the repository root:

```bash
pnpm db:up && pnpm db:setup     # SurrealDB, schema, seed data, read-only dashboard user
npx supabase start
pnpm functions:serve            # in a separate terminal
```

Then, in this folder:

```bash
pnpm install

# One-time. Set SURREAL_DASHBOARD_PASS to the value in the root .env
cp .env.example .env.local

pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) - you'll be redirected to the dashboard.

If something is missing, the dashboard says what and how to fix it instead of failing.

## Scripts

| Script | Does |
| --- | --- |
| `pnpm dev` | Development server |
| `pnpm build` / `pnpm start` | Production build and server |
| `pnpm test` | Unit tests (Node's built-in test runner; needs Node 22.6 or newer) |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint |

## Tech Stack

- **React 19** / **Next.js 16** (App Router) - server components read the data, client components handle interaction
- **Tailwind CSS 4** - styling
- **Zustand** - browser-only state: the request in flight and which conversation to replay
- **Effect** - server-side data access with typed errors and deadlines
- **surrealdb** - the SurrealDB SDK, used on the server as a read-only user

No chart library: the charts are server-rendered HTML and SVG with CSS tooltips.

## Project Structure

```
frontend/
├── app/
│   ├── api/conversations/route.ts   # POST: start a conversation (calls the edge function)
│   ├── api/matches/respond/route.ts # POST: a fruit accepts or declines a match
│   ├── dashboard/
│   │   ├── page.tsx                 # The page: sections, error state, skeleton
│   │   ├── loader.ts                # Reads SurrealDB; failures are returned as data
│   │   ├── fruits/[key]/            # A fruit's page: page.tsx, not-found.tsx, shell.tsx
│   │   └── components/
│   │       ├── new-conversation.tsx     # The two buttons
│   │       ├── conversation-list.tsx    # Recent conversations (links)
│   │       ├── conversation-panel.tsx   # Open / arriving / error / empty
│   │       ├── conversation-view.tsx    # The replayed exchange
│   │       ├── fruit-inbox.tsx          # A fruit's tiles, profile and messages
│   │       ├── match-answer.tsx         # The answers to one match; Accept / Decline
│   │       ├── answer-marks.tsx         # "yes" / "no" / "not yet" and the status chip
│   │       ├── told-pairs.tsx           # Matches and their answers (dashboard table)
│   │       ├── inbox-list.tsx           # The fruits written to most (dashboard card)
│   │       ├── fruit-link.tsx           # A fruit's name, linking to its page
│   │       ├── chips.tsx, data-error.tsx  # Shared by both pages
│   │       ├── kpi-row.tsx              # Nine stat tiles
│   │       ├── charts.tsx               # Trend, histogram, wish outcomes, best pears
│   │       └── refresh-button.tsx
│   ├── globals.css                  # Theme, chart tokens, tooltips, chat bubbles
│   ├── layout.tsx
│   └── page.tsx                     # Home (redirects to /dashboard)
└── lib/
    ├── server/                      # Server only: never bundled for the browser
    │   ├── env.ts                   # Settings from .env.local
    │   ├── surreal.ts               # Read-only connection
    │   ├── queries.ts               # The metrics, conversation and fruit-inbox queries
    │   ├── origin.ts                # Refuses cross-origin writes
    │   └── functions.ts             # Calls the edge functions
    ├── dashboard-model.ts           # Database rows -> view models (pure, tested)
    ├── inbox-model.ts               # Database rows -> a fruit's inbox, paging (pure, tested)
    ├── answers-model.ts             # Database rows -> answers; the request check (pure, tested)
    ├── format.ts                    # Names, percentages, wishes in words (pure, tested)
    ├── types.ts                     # View models; fruit types imported from the functions
    ├── time.ts                      # Time text identical on server and client
    ├── store.ts                     # Zustand store
    └── utils.ts                     # General helpers
```

## How Data Flows

- **Reading.** `page.tsx` → `loader.ts` → `lib/server/queries.ts` → SurrealDB. One request returns every metric, the conversation list and, if the URL names one, the open conversation. The page is rendered on each request and never cached.
- **Starting a conversation.** A button posts to `/api/conversations`; the route calls the edge function from the server; the browser then navigates to `/dashboard?conversation=<id>`, which reads the new conversation and all metrics afresh.
- **Answering a match.** A button on a fruit's page posts to `/api/matches/respond`; the route checks the body and calls the `respond-to-match` edge function from the server; the page is then read again from SurrealDB. The dashboard itself never writes. If the match changed in the meantime the function answers 409 and the page shows why.
- **A fruit's page.** `fruits/[key]/page.tsx` → `loader.ts` → `lib/server/queries.ts`. The key from the URL is checked before it reaches a query; the inbox is read by recipient, 20 messages to a page (`?page=2`). An unknown fruit is a 404.
- **Nothing is duplicated in the browser.** SurrealDB is the only source of truth.

## Settings

All in `.env.local` (see `.env.example`); none are exposed to the browser.

| Variable | Meaning |
| --- | --- |
| `SURREAL_URL`, `SURREAL_NAMESPACE`, `SURREAL_DATABASE` | Where the data is |
| `SURREAL_DASHBOARD_USER`, `SURREAL_DASHBOARD_PASS` | The read-only user created by `pnpm db:setup` |
| `SUPABASE_FUNCTIONS_URL` | Where the edge functions are served |
| `SUPABASE_ANON_KEY` | Optional; needed when the functions verify JWTs |

## Styling

CSS variables in `app/globals.css` define the theme (light and dark follow the system setting). Component classes include:
- `.card`, `.metric-card` - containers
- `.btn-primary` / `.btn-secondary` - buttons
- `.bubble`, `.chip` - the conversation view
- `.viz-hit`, `.viz-tip`, `.viz-column`, `.viz-dot` - charts and their tooltips

Chart colours are the `--viz-*` variables. They were checked for colour-vision deficiency and contrast on both card surfaces; change them together, not one at a time.

## More

Design decisions, metric definitions and the verification record are in [docs/IMPLEMENTATION_GUIDE.md](../docs/IMPLEMENTATION_GUIDE.md), Phase 8.

- [Next.js App Router Docs](https://nextjs.org/docs/app)
- [Zustand Documentation](https://docs.pmnd.rs/zustand)
- [Effect Documentation](https://effect.website/docs)
- [SurrealDB JavaScript SDK](https://surrealdb.com/docs/sdk/javascript)
