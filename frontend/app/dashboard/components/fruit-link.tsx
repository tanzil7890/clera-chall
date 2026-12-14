import Link from "next/link";
import { fruitEmoji, fruitHref, shortFruitId } from "@/lib/format";
import type { FruitType } from "@/lib/types";
import { cn } from "@/lib/utils";

/**
 * A fruit's name, linking to its own page: who it is and everything the
 * matchmaker told it. The name is the one the matchmaker uses in its messages.
 */
export function FruitLink({
  id,
  type,
  className,
}: {
  id: string;
  type: FruitType;
  className?: string;
}) {
  const name = shortFruitId(id);
  return (
    <Link
      href={fruitHref(id)}
      // A fruit page reads SurrealDB; it is loaded when asked for, not on sight.
      prefetch={false}
      title={`Open the inbox of ${name}`}
      className={cn(
        "font-mono underline decoration-[var(--color-border)] decoration-1 underline-offset-4 hover:decoration-current",
        className,
      )}
    >
      <span aria-hidden="true">{fruitEmoji(type)}</span> {name}
    </Link>
  );
}
