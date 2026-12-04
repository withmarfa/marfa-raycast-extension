import { describeFailure } from './failure';
import type { Entry } from './marfa';

export type DetailRead = { kind: 'present'; entry: Entry } | { kind: 'gone' };

export async function readForDetail(
  id: string,
  read: (id: string, state: 'any') => Promise<Entry>,
): Promise<DetailRead> {
  try {
    return { kind: 'present', entry: await read(id, 'any') };
  } catch (error) {
    if (describeFailure(error).kind === 'gone') return { kind: 'gone' };
    throw error;
  }
}
