import { DatabaseSync } from "node:sqlite";
import {
  MobileDeviceEventPeerPageStore,
  type MobileDeviceEventPeerPageDatabase,
} from "../src/device/mobile-device-event-peer-page-store.ts";

class NodeSqliteDatabase implements MobileDeviceEventPeerPageDatabase {
  readonly database: DatabaseSync;
  constructor(database: DatabaseSync) { this.database = database; }
  async execAsync(source: string): Promise<void> { this.database.exec(source); }
  async runAsync(source: string, params: readonly (string | number | null)[] = []): Promise<unknown> { return this.database.prepare(source).run(...params); }
  async getFirstAsync<T>(source: string, params: readonly (string | number | null)[] = []): Promise<T | null> { return (this.database.prepare(source).get(...params) as T | undefined) ?? null; }
  async getAllAsync<T>(source: string, params: readonly (string | number | null)[] = []): Promise<T[]> { return this.database.prepare(source).all(...params) as T[]; }
  async closeAsync(): Promise<void> { this.database.close(); }
}

export async function openMobileEventTestStore(path: string): Promise<{ store: MobileDeviceEventPeerPageStore; database: DatabaseSync }> {
  const database = new DatabaseSync(path);
  const store = new MobileDeviceEventPeerPageStore(new NodeSqliteDatabase(database));
  await store.initialize();
  return { store, database };
}
