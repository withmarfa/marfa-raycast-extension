import { useCachedPromise } from '@raycast/utils';
import { buildRegistry, type Registry } from './display';
import { listTypes } from './marfa';

export function useRegistry(): {
  registry: Registry;
  isLoading: boolean;
  error: Error | undefined;
  revalidate: () => void;
} {
  const types = useCachedPromise(listTypes, [], { onError: () => undefined });
  return {
    registry: buildRegistry(types.data),
    isLoading: types.isLoading,
    error: types.error,
    revalidate: types.revalidate,
  };
}
