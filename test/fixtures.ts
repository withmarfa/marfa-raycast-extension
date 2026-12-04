import type { TypeDefinition } from '../src/marfa';

export function schema(id: string, overrides: Partial<TypeDefinition> = {}): TypeDefinition {
  return { id, version: 1, fields: {}, ...overrides };
}
