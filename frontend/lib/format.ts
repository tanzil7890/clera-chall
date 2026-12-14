/**
 * Display formatting for fruits, scores and wishes — pure, no I/O, so it is
 * usable from server components, client components and tests alike.
 */
import type {
  ConversationLlm,
  CriterionOutcome,
  FruitAttributes,
  FruitPreferences,
  FruitType,
  MatchDecision,
  MatchStatus,
  ShineFactor,
} from "./types.ts";

/** A best match at or above this mutual score counts as a "great pear". */
export const GREAT_PEAR_THRESHOLD = 0.8;

export const ATTRIBUTE_ORDER: readonly (keyof FruitAttributes)[] = [
  "size",
  "weight",
  "hasStem",
  "hasLeaf",
  "hasWorm",
  "shineFactor",
  "hasChemicals",
];

export const ATTRIBUTE_LABELS: Record<keyof FruitAttributes, string> = {
  size: "Size",
  weight: "Weight",
  hasStem: "Stem",
  hasLeaf: "Leaf",
  hasWorm: "Worm",
  shineFactor: "Shine",
  hasChemicals: "Chemicals",
};

const SHINE_LABELS: Record<ShineFactor, string> = {
  dull: "dull",
  neutral: "neutral",
  shiny: "shiny",
  extraShiny: "extra shiny",
};

export const OUTCOME_LABELS: Record<CriterionOutcome, string> = {
  met: "Met",
  partial: "Partly met",
  unknown: "Unknown",
  unmet: "Not met",
};

/** Paired with the label everywhere, so an outcome is never colour alone. */
export const OUTCOME_ICONS: Record<CriterionOutcome, string> = {
  met: "✓",
  partial: "◐",
  unknown: "?",
  unmet: "✕",
};

/** How a single answer is said on screen; null is "no answer yet". */
export function decisionWord(decision: MatchDecision | null): string {
  return decision === "accepted"
    ? "yes"
    : decision === "declined"
    ? "no"
    : "not yet";
}

export const STATUS_LABELS: Record<MatchStatus, string> = {
  open: "Open",
  paired: "A pear",
  declined: "Declined",
  withdrawn: "Withdrawn",
};

/** Paired with the label everywhere, so a status is never colour alone. */
export const STATUS_ICONS: Record<MatchStatus, string> = {
  open: "…",
  paired: "🍐",
  declined: "✕",
  withdrawn: "↩",
};

export function fruitEmoji(type: FruitType): string {
  return type === "apple" ? "🍎" : "🍊";
}

/** 0.8571 → 86 */
export function percent(score: number): number {
  return Math.round(score * 100);
}

/** 0.8571 → "86%"; null → "—" */
export function formatPercent(score: number | null | undefined): string {
  return score == null ? "—" : `${percent(score)}%`;
}

/**
 * The name a fruit goes by on screen, and the name the matchmaker uses in its
 * message: "fruit:seed_orange_07" → "seed_orange_07",
 * "fruit:apple_86b16c4c194f…" → "apple_86b16c4c".
 */
export function shortFruitId(id: string): string {
  const key = fruitKey(id);
  const generated = /^(apple|orange)_([0-9a-f]{32})$/.exec(key);
  return generated ? `${generated[1]}_${generated[2].slice(0, 8)}` : key;
}

/** The part of a record id after the table: "fruit:seed_orange_07" → "seed_orange_07". */
export function fruitKey(id: string): string {
  return id.includes(":") ? id.slice(id.indexOf(":") + 1) : id;
}

/**
 * The two shapes a fruit's key can have: one from the seed file
 * ("seed_orange_07") or one generated on arrival ("apple_" + 32 hex digits).
 * Keys arrive in URLs, so they are checked before they reach a query.
 */
const FRUIT_KEY =
  /^(?:seed_(?:apple|orange)_\d{2,6}|(?:apple|orange)_[0-9a-f]{32})$/;

export function isFruitKey(value: unknown): value is string {
  return typeof value === "string" && FRUIT_KEY.test(value);
}

/**
 * The one shape a conversation's record id has. Ids arrive in URLs and in
 * live events, so they are checked before they reach a query or a link.
 */
const CONVERSATION_ID = /^conversation:conv_[0-9a-f]{32}$/;

export function isConversationId(value: unknown): value is string {
  return typeof value === "string" && CONVERSATION_ID.test(value);
}

/** Where a fruit's own page (its profile and inbox) lives. */
export function fruitHref(id: string): string {
  return `/dashboard/fruits/${fruitKey(id)}`;
}

/** 4684 → "4.7 s"; 20 → "20 ms" */
export function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return "—";
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}

/** Who wrote a matchmaker message: the model and how fast, or the template and why. */
export function describeAuthor(
  llm: Pick<ConversationLlm, "used" | "model" | "latencyMs" | "fallbackReason">,
): string {
  return llm.used
    ? `written by ${llm.model ?? "the model"} in ${formatDuration(llm.latencyMs)}`
    : `built-in template${llm.fallbackReason ? ` (${llm.fallbackReason})` : ""}`;
}

/** 1 → "1 message"; 3 → "3 messages"; (2, "match", "matches") → "2 matches" */
export function countOf(
  count: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? singular : plural}`;
}

/** 55554 → "55.6K" */
export function formatCompact(value: number): string {
  if (value < 10_000) return value.toLocaleString("en-US");
  if (value < 1_000_000) return `${(value / 1000).toFixed(1)}K`;
  return `${(value / 1_000_000).toFixed(1)}M`;
}

function trimNumber(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** What a fruit is, for one attribute: "size 5.7", "no stem", "shine unknown". */
export function describeAttribute(
  attribute: keyof FruitAttributes,
  attributes: FruitAttributes,
): string {
  const label = ATTRIBUTE_LABELS[attribute].toLowerCase();
  const value = attributes[attribute];
  if (value === null) return `${label} unknown`;
  if (attribute === "size") return `size ${trimNumber(value as number)}`;
  if (attribute === "weight") return `${trimNumber(value as number)} g`;
  if (attribute === "shineFactor") return SHINE_LABELS[value as ShineFactor];
  return value ? label : `no ${label}`;
}

/** What a fruit wants, for one attribute; null when it has no such wish. */
export function describeWish(
  attribute: keyof FruitAttributes,
  preferences: FruitPreferences,
): string | null {
  const label = ATTRIBUTE_LABELS[attribute].toLowerCase();
  if (attribute === "size" || attribute === "weight") {
    const range = preferences[attribute];
    if (range == null) return null;
    const unit = attribute === "weight" ? " g" : "";
    const { min, max } = range;
    if (min != null && max != null) {
      return `${label} ${trimNumber(min)}–${trimNumber(max)}${unit}`;
    }
    if (min != null) return `${label} ≥ ${trimNumber(min)}${unit}`;
    if (max != null) return `${label} ≤ ${trimNumber(max)}${unit}`;
    return null;
  }
  if (attribute === "shineFactor") {
    const wanted = preferences.shineFactor;
    if (wanted == null) return null;
    const list = Array.isArray(wanted) ? wanted : [wanted];
    return list.length === 0
      ? null
      : list.map((shine) => SHINE_LABELS[shine]).join(" or ");
  }
  const wanted = preferences[attribute];
  if (wanted == null) return null;
  return wanted ? label : `no ${label}`;
}
