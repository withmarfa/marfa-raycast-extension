import { registerHooks } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';

// Node runs TypeScript as it is, but not an import without its extension.
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('.')
      ? { ...next(`${specifier}.ts`, context), format: 'module-typescript' }
      : next(specifier, context),
});

const { signIn } = await import('../src/auth/sign-in');
const { withTokenLock } = await import('../src/auth/token-lock');
const { fakeRaycast } = await import('./fake-raycast');

const { issuer, folder, holds } = workerData as { issuer: string; folder: string; holds: boolean };
const raycast = fakeRaycast(folder);
if (holds) {
  await withTokenLock(raycast.lockFile, () => {
    parentPort?.postMessage('holds the lock');
    // No message comes, but the listener keeps the worker and its lock from being collected.
    return new Promise((resolve) => parentPort?.once('message', resolve));
  });
}
parentPort?.postMessage(await signIn(issuer, raycast));
