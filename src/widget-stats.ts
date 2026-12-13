import type { Overview } from './marfa';

export interface StatRow {
  id: string;
  title: string;
  value: string;
  tooltip?: string;
}

function count(counts: Record<string, number>, state: string): number {
  const value = counts[state];
  return typeof value === 'number' ? value : 0;
}

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

export function statRows(states: Record<string, number>, overview: Overview): StatRow[] {
  const types = overview.types ?? [];
  const inUse = types.filter((type) => type.count > 0).length;
  const more = overview.truncated?.types !== undefined && (types.at(-1)?.count ?? 0) > 0;
  const rows: StatRow[] = [
    { id: 'active', title: 'Active', value: count(states, 'active').toLocaleString() },
    { id: 'archived', title: 'Archived', value: count(states, 'archived').toLocaleString() },
    { id: 'trashed', title: 'In Trash', value: count(states, 'trashed').toLocaleString() },
    {
      id: 'types',
      title: 'Types in use',
      value: `${inUse.toLocaleString()}${more ? '+' : ''}`,
      tooltip: `${plural(types.length, 'type', 'types')} readable with this key`,
    },
  ];
  const top = overview.tags?.[0];
  if (top) {
    rows.push({
      id: 'top-tag',
      title: `Top tag: ${top.tag}`,
      value: top.count.toLocaleString(),
      tooltip: `${plural(top.count, 'active item', 'active items')} carry ${top.tag}`,
    });
  }
  return rows;
}
