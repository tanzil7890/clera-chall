/**
 * Record ids that arrive from outside (a request body) are checked against
 * the shapes this system produces before they come near a query.
 *
 * A fruit is either from the seed file ("fruit:seed_orange_07") or was
 * generated on arrival ("fruit:apple_" + 32 hex digits, see newRecordKey).
 */
const FRUIT_ID =
  /^fruit:(?:seed_(?:apple|orange)_\d{2,6}|(?:apple|orange)_[0-9a-f]{32})$/;

export function isFruitId(value: unknown): value is string {
  return typeof value === "string" && FRUIT_ID.test(value);
}
