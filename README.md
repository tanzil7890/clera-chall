# Coding Challenge - Matchmaking System

## Introduction

Hey! Welcome to our little take home challenge. We won't force Leetcode problems down your throat. Instead, what we do here at Clera is build, so therefore, we expect you to build cool stuff too!

But what and why are we building? Well, a lot of the world revolves around matchmaking. The fact that you and I exist is proof of that. A not so insignificant portion of what shapes a person's life is determined by matchmaking: friends, love, jobs. I mean hell, what we're doing right now at this very moment is matchmaking. Despite its prevalence, it is still quite the difficult task. So let's tackle it together—on a small scale at least. Our goal is to connect apples to oranges. Just because we shouldn't compare apples to oranges, doesn't mean we can't try to create a perfect pear… pair.

## Problem Statement

The abstract idea of the project is simple. In one basket we have apples, each apple has preferences that it wishes its orange to fulfill. In another basket we have oranges, each orange obviously also has preferences that it wishes a potential apple to meet. Our job is to:

1. Match them based on their joint preferences
2. Communicate to both parties that we've found them a match

We're going to be creating a small fullstack application that will encompass everything from frontend, edge functions as our backend and a bit of creative problem solving on your end to make this come to life.

## Tech Stack

Let me lay out the tech stack real quick before I get into more specifics.

### Frontend
- React
- Next.js
- Tailwind CSS
- Zustand
- Effect

### Backend
- Trigger.dev
- Supabase Edge Functions
- SurrealDB

### Agentic Components
- AI SDK

## Implementation Details

### Data Setup

In the `data` folder you will find a JSON file called `raw_apples_and_oranges.json`. It contains an array of apples and oranges with relevant attributes and their preferences. The first task is to create a SurrealDB instance that will hold this data. All design decisions regarding data storage are up to you, whatever helps achieve the goal best. This gives us our main pool of apples and oranges to draw from during the system's core cycle.

✅ *Implemented:* `pnpm db:setup` creates the schema (`surrealdb/migrations/001_init.surql`) and loads the 40 fruits into a single `fruit` table, with matches stored as graph edges. It can be re-run safely.

### Core System

Now that we have our data and access to it, we need to implement the core of our system. Two edge functions are provided: `get-incoming-apple` and `get-incoming-orange`. Both follow the same task flow:

#### Task Flow

1. **Generate a new fruit instance** ✅ *Implemented*
   - Uses `generateApple()` or `generateOrange()` from `_shared/generateFruit.ts`
   - Attributes are randomly generated using a normal distribution
   - Preferences are generated with relaxed constraints (not too strict)

2. **Capture the fruit's communication** ✅ *Implemented*
   - `communicateAttributes(fruit)` - Returns a human-readable description of the fruit's physical characteristics
   - `communicatePreferences(fruit)` - Returns a human-readable description of what the fruit is looking for in a match
   - Both functions have extensive variability with multiple templates and phrasings

3. **Store the new fruit in SurrealDB** ✅ *Implemented*
   - Connects to SurrealDB over HTTP as a least-privilege database user (`_shared/db/client.ts`)
   - Inserts the fruit record with attributes, preferences and the fruit's own words (`_shared/db/fruitStore.ts`)

4. **Match the fruit to potential partners** ✅ *Implemented*
   - Queries existing fruits of the opposite type from SurrealDB
   - Scores each pairing in both directions and combines them into a mutual compatibility score (`_shared/matching/`)
   - Returns the ranked matches and stores them as `apple -> orange` graph edges (`_shared/db/matchStore.ts`)

5. **Communicate matching results via LLM** ✅ *Implemented*
   - Generates the matchmaker's message with the AI SDK (`_shared/llm/narrator.ts`)
   - The message explains the match from both sides and quotes the compatibility scores
   - **Both parties are told:** the fruit's best partner gets its own message, written at the same time and from its point of view (which of its wishes the newcomer meets, and the other way round)
   - Falls back to a deterministic template when no API key is set or the model is unavailable, so a request never fails because of the LLM

**After the five steps** ✅ *Implemented:* each of the two fruits can **accept or decline** the match it was told about (edge function `respond-to-match`, logic in `_shared/respond.ts`). A yes from both makes a pear: the two leave the pool and are no longer proposed to anyone. One no closes the match.

The five steps run in `_shared/pipeline.ts`; both edge functions call it through `_shared/http.ts`. Every run is also logged as a `conversation` with ordered `message` records, ready for the visualization. Design decisions, the data model and the verification record are in [docs/IMPLEMENTATION_GUIDE.md](docs/IMPLEMENTATION_GUIDE.md).

#### Running the Backend Locally

Requires Docker, pnpm and Deno 2.

```bash
# One-time: environment files (from project root)
cp .env.example .env                                         # then change the three passwords
cp supabase/functions/.env.example supabase/functions/.env   # same SURREAL_PASS; add ANTHROPIC_API_KEY

# Start SurrealDB, then create the schema and load the 40 seed fruits
pnpm db:up
pnpm db:setup

# Start Supabase local environment
npx supabase start

# Serve edge functions (in a separate terminal)
pnpm functions:serve

# Test the functions
curl http://127.0.0.1:54321/functions/v1/get-incoming-apple -H "Content-Type: application/json" -d '{}'
curl http://127.0.0.1:54321/functions/v1/get-incoming-orange -H "Content-Type: application/json" -d '{}'

# A fruit answers a match both were told about (ids from the responses above)
curl http://127.0.0.1:54321/functions/v1/respond-to-match -H "Content-Type: application/json" \
  -d '{"fruitId":"fruit:…","partnerId":"fruit:…","decision":"accept"}'   # or "decline"

# Run tests, type-check and lint
pnpm functions:test
pnpm functions:check
```

Each call returns the matchmaker's `message` plus the stored `fruit`, the ranked `matches` with their score breakdown, the `partnerMessage` sent to the best partner, the `conversationId`, and `llm` / `meta` details. Without `ANTHROPIC_API_KEY` the functions still answer, with `"llm": {"used": false}`.

#### Running the Frontend Locally

```bash
# Navigate to frontend directory
cd frontend

# Install dependencies
pnpm install

# One-time: environment file. Set SURREAL_DASHBOARD_PASS to the value in the root .env
cp .env.example .env.local

# Start the development server
pnpm dev

# Tests, type-check, lint
pnpm test && pnpm typecheck && pnpm lint
```

The frontend will be available at `http://localhost:3000`. The dashboard is at `/dashboard`. It needs SurrealDB running (`pnpm db:up`, `pnpm db:setup`) and, to start new conversations, the edge functions (`pnpm functions:serve`).

### Visualization

To tie it all together, you will create a visualization (you may choose the medium) of this flow. In other words, it should be possible for us to "start a new conversation" and visualize the resulting "conversation".

✅ *Implemented:* on the dashboard, **New apple** and **New orange** start a conversation. It is then replayed step by step as the exchange it was: the fruit introduces itself and says what it wants, the system stores it and compares it with the whole pool, every proposed partner is shown with its score and the outcome of each wish on both sides, and the matchmaker (the LLM) answers, first to the fruit that arrived and then to its best partner. Every conversation has its own URL and can be reopened from the list. Every fruit has its own page too, reached from its name anywhere on the dashboard: who it is, and its **inbox** — everything the matchmaker ever told it, whether it had just arrived or was the best match of a newcomer. That page is also where a fruit **accepts or declines** a match.

### Metrics & Analytics

Our goal is to match as best we can, but how do I know if our solution is any good? You tell me! In the frontend application, include an admin dashboard with metrics that you can track and help convince me that the system is performing well and we are creating great pears.

✅ *Implemented:* the dashboard reads everything from SurrealDB on each load. The headline is the **great-pear rate** (arrivals whose best match scores 80% or more), and next to it the number that keeps it honest: the **best match against the pool average**, i.e. how much better the proposed partner is than a random one. Further views show the distribution of best matches, the balance between the two sides of a pair, which kinds of wishes go unmet, how many fruits are never proposed to anyone, and how often and how fast the LLM answers. Beside the scores stands what the fruits actually said: **pears made** (matches both fruits accepted), the share of answers that were a yes, how many fruits are still in the pool, and a table of the latest matches with each side's answer. Each number has its definition printed beside it.

**Real-time updates** ✅ *Implemented:* the dashboard and every fruit's page update by themselves. When a fruit arrives or a match is answered, from this tab, another one or a `curl` in a terminal, SurrealDB reports the change through live queries to the Next.js server, which relays it to every open tab as server-sent events. A feed at the top (**Happening now**) says what happened (a fruit is arriving, it arrived and whom it was matched with, a yes, a pear, a no), a chip says whether the page is **Live**, and the numbers are read again from SurrealDB, so what is on screen is always what is stored. If the connection is lost the chip says so, and the page catches up by itself when it is back.

## Hard Requirements

- The data must be loaded into and queried from SurrealDB
- The communication between the system and the fruits need to be visualized in a medium of your choosing
- You must communicate the matchmaking results through an LLM

## Additional Notes

- You may serve the edge functions locally.

- We encourage you to utilize AI as you see fit throughout this challenge; seeing as you will need to build many aspects of the solution quickly. Regardless of how the code is created, you will be expected to own it. This ownership includes:
  - Explaining all generated code
  - Justifying all design decisions
  - Displaying creativity in your solution

- Also feel free to change anything and everything in the template. Just because someone wrote it, doesn't mean it is right or perfect. So let's hold each other accountable and call out anything we see to keep the collective quality up and solve the problem together.

## File Structure

```
Root
├── frontend/                          # Next.js application
│   ├── app/
│   │   ├── api/conversations/         # POST: start a new conversation
│   │   ├── api/matches/respond/       # POST: a fruit accepts or declines a match
│   │   ├── api/live/                  # GET: live updates as server-sent events
│   │   ├── dashboard/                 # Dashboard: conversations and metrics
│   │   │   ├── page.tsx, loader.ts
│   │   │   ├── layout.tsx             # One live connection for all dashboard pages
│   │   │   ├── fruits/[key]/          # A fruit's page: profile and inbox
│   │   │   └── components/            # Conversation view, fruit inbox, live feed, charts, stat tiles
│   │   └── page.tsx                   # Main entry point
│   └── lib/
│       ├── server/                    # Read-only SurrealDB access, live queries, edge-function call
│       ├── dashboard-model.ts         # Database rows -> metrics (pure, tested)
│       ├── inbox-model.ts             # Database rows -> a fruit's inbox (pure, tested)
│       ├── live-model.ts              # A changed row -> a live event; the feed (pure, tested)
│       ├── live-hub.ts                # One database connection for all open tabs (pure, tested)
│       ├── format.ts, types.ts        # Display formatting, shared types
│       ├── store.ts, live-store.ts    # Zustand: browser-only state
│       └── utils.ts                   # Utility functions
│
├── supabase/
│   ├── config.toml                    # Supabase local configuration
│   └── functions/
│       ├── .env.example               # Environment of the edge functions
│       ├── _shared/
│       │   ├── generateFruit.ts       # Fruit generation & communication (steps 1-2)
│       │   ├── generateFruit.test.ts  # Deno tests
│       │   ├── domain.ts              # Shared types and ports
│       │   ├── config.ts              # Validated environment configuration
│       │   ├── pipeline.ts            # Task flow steps 1-5
│       │   ├── respond.ts             # Accept / decline a match
│       │   ├── http.ts                # Handler shared by both functions
│       │   ├── db/                    # SurrealDB client and stores (step 3)
│       │   ├── matching/              # Scoring and ranking (step 4)
│       │   ├── llm/                   # Prompt and LLM narrator (step 5)
│       │   └── deno.json              # Shared dependencies
│       ├── get-incoming-apple/
│       │   ├── index.ts               # Apple edge function
│       │   └── deno.json
│       ├── get-incoming-orange/
│       │   ├── index.ts               # Orange edge function
│       │   └── deno.json
│       └── respond-to-match/
│           ├── index.ts               # A fruit accepts or declines a match
│           └── deno.json
│
├── surrealdb/
│   ├── migrations/                    # Schema and data migrations (001 init … 005 accept / decline)
│   ├── setup.ts                       # Bootstrap, migrate and seed (pnpm db:setup)
│   └── deno.json
│
├── data/
│   ├── README.md                      # Data schema documentation
│   └── raw_apples_and_oranges.json    # Seed data (40 fruits)
│
├── docs/
│   └── IMPLEMENTATION_GUIDE.md        # Design decisions and verification record
│
├── docker-compose.yml                 # Local SurrealDB
├── .env.example                       # Root environment (SurrealDB credentials)
├── package.json                       # Root dependencies and scripts
└── README.md                          # This file
```
