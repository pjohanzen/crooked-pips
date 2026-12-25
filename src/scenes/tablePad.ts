/** Something the gamepad can stand on, and where its middle is. */
export interface PadStop {
  id: string;
  x: number;
}

/** The stop a direction leads to. Rows run from top to bottom, and empty ones are stepped over. */
export function padStep(rows: readonly (readonly PadStop[])[], from: string, key: string): string {
  const row = rows.findIndex((stops) => stops.some((s) => s.id === from));
  const here = rows[row]?.findIndex((s) => s.id === from) ?? -1;
  const stop = rows[row]?.[here];
  if (!stop) return from;
  if (key === 'ArrowLeft') return rows[row]![here - 1]?.id ?? from;
  if (key === 'ArrowRight') return rows[row]![here + 1]?.id ?? from;
  const step = key === 'ArrowUp' ? -1 : 1;
  for (let i = row + step; rows[i]; i += step) {
    const near = rows[i]!;
    if (near.length > 0) return near.reduce((a, b) => (Math.abs(b.x - stop.x) < Math.abs(a.x - stop.x) ? b : a)).id;
  }
  return from;
}
