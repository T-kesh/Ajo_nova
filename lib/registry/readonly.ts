import type { CircleRecord, CreationIntent, IndexedEvent } from './store';
import { ApiError } from '../stellar/transaction';

export class ReadOnlyRegistry {
  readonly mode = 'readonly' as const;
  readonly writable = false;
  private counters = new Map<string, { count: number; expires: number }>();
  constructor(private circles: CircleRecord[]) {}
  list(member?: string) { return this.circles.filter(circle => !member || circle.members.includes(member)); }
  get(id: string) { return this.circles.find(circle => circle.id === id); }
  private blocked(): never { throw new ApiError(503, 'STORAGE_NOT_CONFIGURED', 'Circle creation is temporarily unavailable. The deployment needs a shared database; existing deployed circles remain readable.'); }
  put(_circle: CircleRecord) { return this.blocked(); }
  intent(_intent: CreationIntent) { return this.blocked(); }
  getIntent(_id: string): CreationIntent | undefined { return this.blocked(); }
  pendingIntents(): CreationIntent[] { return []; }
  state<T>(_id: string): T | undefined { return undefined; }
  saveState(_id: string, _value: unknown) { return this.blocked(); }
  index(_id: string, _events: IndexedEvent[], _cursor: string | null, _ledger: number) { return this.blocked(); }
  checkpoint(_id: string) { return { cursor: null, last_ledger: 0 }; }
  events(_id: string, _before = Number.MAX_SAFE_INTEGER, _limit = 50, _beforeId = ''): IndexedEvent[] { return []; }
  acquire(_id: string, _owner: string, _seconds = 300) { return this.blocked(); }
  renew(_id: string, _owner: string, _seconds = 300) { return this.blocked(); }
  release(_id: string, _owner: string) { return this.blocked(); }
  rateLimit(id: string, max: number, seconds: number) {
    const now = Date.now();
    for (const [key, value] of this.counters) if (value.expires <= now) this.counters.delete(key);
    const value = this.counters.get(id) || { count: 0, expires: now + seconds * 1000 };
    value.count++; this.counters.set(id, value); return value.count <= max;
  }
  close() {}
}
