import * as SQLite from "expo-sqlite";
import {
  MobileDeviceEventPeerPageStore,
  type MobileDeviceEventPeerPageDatabase,
} from "./mobile-device-event-peer-page-store.ts";

class ExpoSQLiteMobileDeviceEventPeerPageDatabase implements MobileDeviceEventPeerPageDatabase {
  constructor(private readonly database: SQLite.SQLiteDatabase) {}

  execAsync(source: string): Promise<void> {
    return this.database.execAsync(source);
  }

  runAsync(source: string, params: readonly (string | number | null)[] = []): Promise<unknown> {
    return this.database.runAsync(source, [...params]);
  }

  getFirstAsync<T>(source: string, params: readonly (string | number | null)[] = []): Promise<T | null> {
    return this.database.getFirstAsync<T>(source, [...params]);
  }

  getAllAsync<T>(source: string, params: readonly (string | number | null)[] = []): Promise<T[]> {
    return this.database.getAllAsync<T>(source, [...params]);
  }

  closeAsync(): Promise<void> {
    return this.database.closeAsync();
  }
}

export async function openMobileDeviceEventPeerPageStore(
  databaseName = "ling-mobile-device-event-peer.db",
): Promise<MobileDeviceEventPeerPageStore> {
  const database = await SQLite.openDatabaseAsync(databaseName);
  const store = new MobileDeviceEventPeerPageStore(new ExpoSQLiteMobileDeviceEventPeerPageDatabase(database));
  await store.initialize();
  return store;
}
