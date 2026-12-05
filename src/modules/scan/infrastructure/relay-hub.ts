/**
 * In-memory fan-out of relayed scans to the browser tabs of the same user (Server-Sent Events).
 * The app runs as a single instance, so memory is enough; kept on globalThis to survive dev reloads.
 * A scan sent while no tab is listening is simply dropped (the billing program already has it).
 */
type Listener = (code: string) => void;

const globalHub = globalThis as unknown as { __scanRelayHub?: Map<string, Set<Listener>> };
const listeners = (globalHub.__scanRelayHub ??= new Map<string, Set<Listener>>());

export function subscribeRelay(userId: string, listener: Listener): () => void {
  const set = listeners.get(userId) ?? new Set<Listener>();
  set.add(listener);
  listeners.set(userId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(userId);
  };
}

/** Returns how many tabs received the code. */
export function publishRelay(userId: string, code: string): number {
  const set = listeners.get(userId);
  if (!set) return 0;
  for (const listener of set) listener(code);
  return set.size;
}
