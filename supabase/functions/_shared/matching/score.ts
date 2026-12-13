/**
 * Compatibility scoring — pure functions, no I/O.
 *
 * A directional score answers: "how well do B's attributes satisfy A's
 * preferences?" as a weighted mean of per-wish satisfactions in [0, 1].
 * The mutual score is the harmonic mean of both directions, so a pairing
 * only scores high when BOTH fruits are satisfied.
 */
import type {
  FruitAttributes,
  FruitPreferences,
  NumberRange,
  ShineFactor,
} from "../generateFruit.ts";
import type {
  CriterionOutcome,
  CriterionResult,
  DirectionalScore,
} from "../domain.ts";

/** Stored with every match. Bump when weights or formulas change. */
export const ALGORITHM_VERSION = "v1";

export interface ScoringConfig {
  /** Relative importance of each wish. */
  weights: Record<keyof FruitAttributes, number>;
  /** Distance outside a range at which satisfaction reaches 0. */
  tolerance: { size: number; weight: number };
  /** Satisfaction when the partner's attribute is unknown (null). */
  unknownSatisfaction: number;
  /** Satisfaction lost per step on the dull → extraShiny scale. */
  shineStepPenalty: number;
}

export const DEFAULT_SCORING: ScoringConfig = {
  // Worms and chemicals are health wishes, so they weigh more than looks.
  weights: {
    size: 1,
    weight: 1,
    hasStem: 1,
    hasLeaf: 1,
    hasWorm: 2,
    shineFactor: 1,
    hasChemicals: 1.5,
  },
  // One standard deviation of the generator (SIZE_STD_DEV, WEIGHT_STD_DEV).
  tolerance: { size: 2, weight: 50 },
  unknownSatisfaction: 0.5,
  shineStepPenalty: 0.5,
};

const SHINE_SCALE: readonly ShineFactor[] = [
  "dull",
  "neutral",
  "shiny",
  "extraShiny",
];
const BOOLEAN_ATTRIBUTES = [
  "hasStem",
  "hasLeaf",
  "hasWorm",
  "hasChemicals",
] as const;

const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/** 1 inside the range, falling linearly to 0 at `tolerance` outside it. */
export function rangeSatisfaction(
  value: number,
  range: NumberRange,
  tolerance: number,
): number {
  const below = range.min != null && value < range.min ? range.min - value : 0;
  const above = range.max != null && value > range.max ? value - range.max : 0;
  const distance = below + above;
  return distance === 0 ? 1 : Math.max(0, 1 - distance / tolerance);
}

/** 1 for an accepted value, minus `stepPenalty` per step to the nearest accepted one. */
export function shineSatisfaction(
  value: ShineFactor,
  accepted: ShineFactor | ShineFactor[],
  stepPenalty: number,
): number {
  const acceptedList = Array.isArray(accepted) ? accepted : [accepted];
  if (acceptedList.length === 0) return 1;
  const position = SHINE_SCALE.indexOf(value);
  const steps = Math.min(
    ...acceptedList.map((shine) =>
      Math.abs(SHINE_SCALE.indexOf(shine) - position)
    ),
  );
  return Math.max(0, 1 - steps * stepPenalty);
}

function outcomeOf(satisfaction: number): CriterionOutcome {
  if (satisfaction >= 1) return "met";
  return satisfaction <= 0 ? "unmet" : "partial";
}

/**
 * Scores `preferences` (what one fruit wants) against `attributes` (what the
 * other fruit is). A fruit with no preferences is satisfied by anyone: 1.
 */
export function scorePreferences(
  preferences: FruitPreferences,
  attributes: FruitAttributes,
  config: ScoringConfig = DEFAULT_SCORING,
): DirectionalScore {
  const criteria: CriterionResult[] = [];

  // `satisfaction === null` means the partner's attribute is unknown.
  const add = (
    attribute: keyof FruitAttributes,
    satisfaction: number | null,
  ) => {
    criteria.push({
      attribute,
      outcome: satisfaction === null ? "unknown" : outcomeOf(satisfaction),
      satisfaction: round4(satisfaction ?? config.unknownSatisfaction),
      weight: config.weights[attribute],
    });
  };

  for (const attribute of ["size", "weight"] as const) {
    const range = preferences[attribute];
    if (range == null) continue;
    const value = attributes[attribute];
    add(
      attribute,
      value === null
        ? null
        : rangeSatisfaction(value, range, config.tolerance[attribute]),
    );
  }

  for (const attribute of BOOLEAN_ATTRIBUTES) {
    const wanted = preferences[attribute];
    if (wanted == null) continue;
    const actual = attributes[attribute];
    add(attribute, actual === null ? null : actual === wanted ? 1 : 0);
  }

  if (preferences.shineFactor != null) {
    const actual = attributes.shineFactor;
    add(
      "shineFactor",
      actual === null ? null : shineSatisfaction(
        actual,
        preferences.shineFactor,
        config.shineStepPenalty,
      ),
    );
  }

  if (criteria.length === 0) return { score: 1, criteria };

  const totalWeight = criteria.reduce(
    (sum, criterion) => sum + criterion.weight,
    0,
  );
  const weighted = criteria.reduce(
    (sum, criterion) => sum + criterion.satisfaction * criterion.weight,
    0,
  );
  return { score: round4(weighted / totalWeight), criteria };
}

/** Harmonic mean: high only when both directions are high; 0 if either is 0. */
export function mutualScore(a: number, b: number): number {
  return a + b === 0 ? 0 : round4((2 * a * b) / (a + b));
}
