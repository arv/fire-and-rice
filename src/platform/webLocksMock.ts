/**
 * Web Locks as the browser has them, for tests (Node has none): one holder
 * of a name at a time, the rest in the order they asked. Shared by every
 * caller handed the same object, as the browser's are by its tabs.
 */
export function webLocks(): Pick<LockManager, 'request'> {
  const held = new Map<string, Promise<unknown>>();
  return {
    request: (<T>(name: string, run: () => Promise<T>): Promise<T> => {
      const next = (held.get(name) ?? Promise.resolve()).then(run);
      held.set(
        name,
        next.catch(() => {}),
      );
      return next;
    }) as LockManager['request'],
  };
}
