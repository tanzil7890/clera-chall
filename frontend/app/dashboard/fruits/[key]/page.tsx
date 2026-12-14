import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isFruitKey, shortFruitId } from "@/lib/format";
import { DataError } from "../../components/data-error";
import { FruitInboxView } from "../../components/fruit-inbox";
import { getFruitInbox } from "../../loader";
import { FruitPageShell } from "./shell";

/** A fruit's page reads SurrealDB on every request, like the dashboard. */
export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ key: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata(
  { params }: PageProps,
): Promise<Metadata> {
  const { key } = await params;
  return {
    title: isFruitKey(key)
      ? `${shortFruitId(key)} · inbox | Matchmaking Dashboard`
      : "Fruit not found | Matchmaking Dashboard",
  };
}

/**
 * One fruit and its inbox. There is deliberately no streaming boundary here:
 * the data is read before anything is sent, so an unknown fruit is a real 404.
 */
export default async function FruitPage({ params, searchParams }: PageProps) {
  const { key } = await params;
  // The key comes from the URL: nothing but a real fruit key reaches a query.
  if (!isFruitKey(key)) notFound();

  const { page } = await searchParams;
  const load = await getFruitInbox(
    key,
    typeof page === "string" ? page : undefined,
  );
  if (load.ok && load.data === null) notFound();

  return (
    <FruitPageShell>
      {load.ok && load.data
        ? <FruitInboxView inbox={load.data} />
        : !load.ok && <DataError kind={load.kind} message={load.message} />}
    </FruitPageShell>
  );
}
