import { nanoid } from 'nanoid';
import type { EngineEvent } from '@polyperp/shared';

type Handler = (event: EngineEvent) => void;

export class EventBus {
  private handlers = new Map<string, Set<Handler>>();
  private globalHandlers = new Set<Handler>();
  private sequence = 0;
  private log: EngineEvent[] = [];

  emit(type: string, payload: unknown): EngineEvent {
    const event: EngineEvent = {
      id: nanoid(),
      type,
      payload,
      sequence: ++this.sequence,
      timestamp: new Date().toISOString(),
    };
    this.log.push(event);
    if (this.log.length > 10000) this.log.shift();

    for (const h of this.globalHandlers) h(event);
    for (const h of this.handlers.get(type) ?? []) h(event);
    for (const h of this.handlers.get('*') ?? []) h(event);
    return event;
  }

  on(type: string, handler: Handler): () => void {
    if (!this.handlers.has(type)) this.handlers.set(type, new Set());
    this.handlers.get(type)!.add(handler);
    return () => this.handlers.get(type)?.delete(handler);
  }

  onAll(handler: Handler): () => void {
    this.globalHandlers.add(handler);
    return () => this.globalHandlers.delete(handler);
  }

  getLog(since?: number): EngineEvent[] {
    if (since === undefined) return [...this.log];
    return this.log.filter((e) => e.sequence > since);
  }

  getSequence(): number {
    return this.sequence;
  }
}

export const eventBus = new EventBus();
