import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';

const SQLITE_BUSY = 5;

// Raycast 2.18.1 runs each command and AI tool in a worker of one Node process. A write transaction
// on a shared file lets in one at a time, and ends with the worker that holds it. Web Locks do
// neither in Node 26.15.1: two workers can hold one lock at once, and a queued request isn't woken
// when the worker that holds the lock ends.
export async function withTokenLock<T>(file: string, work: () => Promise<T>): Promise<T> {
  const lock = new DatabaseSync(file);
  try {
    while (!taken(lock)) await sleep(50);
    return await work();
  } finally {
    lock.close();
  }
}

function taken(lock: DatabaseSync): boolean {
  try {
    lock.exec('BEGIN IMMEDIATE');
    return true;
  } catch (error) {
    if ((error as { errcode?: number }).errcode === SQLITE_BUSY) return false;
    throw error;
  }
}
