/** A row of small labels: a fruit's recorded attributes, or its wishes. */
export function Chips({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="mt-2 flex flex-wrap gap-1.5">
      {items.map((item) => <li key={item} className="chip text-muted">{item}</li>)}
    </ul>
  );
}
