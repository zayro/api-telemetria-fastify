import type {
  EventInput,
  Item,
  StoredEvent,
} from "../../../domain/model/models.js";

export interface EventConsumerUseCase {
  recordConsumedEvent(event: EventInput): Promise<void>;
}

export interface UseCases extends EventConsumerUseCase {
  simulate(delayMs: number): Promise<void>;
  createItem(name: string): Promise<Item>;
  listItems(): Promise<{ source: "cache" | "db"; items: Item[] }>;
  createEvent(name: string): Promise<StoredEvent>;
  listEvents(): Promise<StoredEvent[]>;
  getEvent(eventId: string): Promise<StoredEvent>;
  updateEvent(eventId: string, name: string): Promise<StoredEvent>;
  deleteEvent(eventId: string): Promise<void>;
}
