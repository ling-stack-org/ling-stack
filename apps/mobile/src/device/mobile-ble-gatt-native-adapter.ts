import { isMobileBleGattNotificationV1, isMobileBleGattProfileV1, isMobileBleGattScanResultV1, isMobileBleGattServiceSnapshotV1, type MobileBleGattNotificationV1, type MobileBleGattScanResultV1, type MobileBleGattServiceSnapshotV1 } from "@ling-stack/contracts";
import type { MobileBleGattAdapter, MobileBleGattConnectionV1 } from "./mobile-ble-gatt-bridge";

export interface MobileBleGattNativeApi {
  scan(serviceUuid: string | null, timeoutMs: number): Promise<string>;
  open(peripheralId: string, timeoutMs: number): Promise<string>;
  discover(handle: string, timeoutMs: number): Promise<string>;
  read(handle: string, serviceUuid: string, characteristicUuid: string, timeoutMs: number): Promise<string>;
  write(handle: string, serviceUuid: string, characteristicUuid: string, payloadBase64: string, withResponse: boolean, timeoutMs: number): Promise<void>;
  subscribe(handle: string, serviceUuid: string, characteristicUuid: string, timeoutMs: number): Promise<void>;
  unsubscribe(handle: string, serviceUuid: string, characteristicUuid: string, timeoutMs: number): Promise<void>;
  close(handle: string): void | Promise<void>;
  addListener?(eventName: "onNotification", listener: (event: MobileBleGattNotificationV1) => void): { remove(): void };
}

export type MobileBleGattNativeAdapterErrorCode = "connection_failed" | "device_offline" | "timeout" | "invalid_native_result";
export class MobileBleGattNativeAdapterError extends Error { readonly code: MobileBleGattNativeAdapterErrorCode; constructor(code: MobileBleGattNativeAdapterErrorCode, message: string, options?: ErrorOptions) { super(message, options); this.code = code; this.name = "MobileBleGattNativeAdapterError"; } }

export class NativeMobileBleGattAdapter implements MobileBleGattAdapter {
  readonly #api: MobileBleGattNativeApi;
  readonly #timeoutMs: number;
  #handle?: string;
  constructor(options: { readonly api: MobileBleGattNativeApi; readonly timeoutMs?: number }) { this.#api = options.api; this.#timeoutMs = options.timeoutMs ?? 10_000; }
  async scan(serviceUuid?: string): Promise<readonly MobileBleGattScanResultV1[]> { return parseJsonArray(await this.#api.scan(serviceUuid ?? null, this.#timeoutMs), isMobileBleGattScanResultV1, "scan"); }
  /** Opens a selected peripheral only for service discovery and always closes the native handle. */
  async discoverPeripheral(peripheralId: string): Promise<readonly MobileBleGattServiceSnapshotV1[]> {
    let handle: string | undefined;
    try {
      handle = await this.#api.open(peripheralId, this.#timeoutMs);
      if (typeof handle !== "string" || !handle.trim()) throw new MobileBleGattNativeAdapterError("invalid_native_result", "BLE native module returned an invalid handle");
      return parseJsonArray(await this.#api.discover(handle, this.#timeoutMs), isMobileBleGattServiceSnapshotV1, "discover");
    } catch (error) {
      if (error instanceof MobileBleGattNativeAdapterError) throw error;
      throw new MobileBleGattNativeAdapterError("connection_failed", errorMessage(error), { cause: error });
    } finally {
      if (handle) await this.#api.close(handle);
    }
  }
  async connect(input: MobileBleGattConnectionV1): Promise<{ readonly handle: string; readonly connectionRevision: string; readonly profileRevision: string }> {
    if (!isMobileBleGattProfileV1(input.profile)) throw new MobileBleGattNativeAdapterError("invalid_native_result", "BLE profile is invalid");
    if (this.#handle) await this.disconnect(input);
    try { const handle = await this.#api.open(input.profile.peripheralId, this.#timeoutMs); if (typeof handle !== "string" || !handle.trim()) throw new MobileBleGattNativeAdapterError("invalid_native_result", "BLE native module returned an invalid handle"); this.#handle = handle; return { handle, connectionRevision: input.connectionRevision, profileRevision: input.profile.profileRevision }; }
    catch (error) { this.#handle = undefined; if (error instanceof MobileBleGattNativeAdapterError) throw error; throw new MobileBleGattNativeAdapterError("connection_failed", errorMessage(error), { cause: error }); }
  }
  async discover(input: MobileBleGattConnectionV1): Promise<readonly MobileBleGattServiceSnapshotV1[]> { return parseJsonArray(await this.#api.discover(this.requireHandle(), this.#timeoutMs), isMobileBleGattServiceSnapshotV1, "discover"); }
  async read(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string }): Promise<string> { return canonicalBase64(await this.#api.read(this.requireHandle(), input.serviceUuid, input.characteristicUuid, this.#timeoutMs)); }
  async write(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string; readonly payloadBase64: string; readonly withResponse: boolean }): Promise<void> { await this.#api.write(this.requireHandle(), input.serviceUuid, input.characteristicUuid, canonicalBase64(input.payloadBase64), input.withResponse, this.#timeoutMs); }
  async subscribe(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string }): Promise<void> { await this.#api.subscribe(this.requireHandle(), input.serviceUuid, input.characteristicUuid, this.#timeoutMs); }
  async unsubscribe(input: MobileBleGattConnectionV1 & { readonly serviceUuid: string; readonly characteristicUuid: string }): Promise<void> { await this.#api.unsubscribe(this.requireHandle(), input.serviceUuid, input.characteristicUuid, this.#timeoutMs); }
  async disconnect(input: MobileBleGattConnectionV1): Promise<void> { const handle = this.#handle; this.#handle = undefined; if (handle) await this.#api.close(handle); }
  onNotification(listener: (notification: MobileBleGattNotificationV1) => void): { remove(): void } { if (!this.#api.addListener) throw new MobileBleGattNativeAdapterError("invalid_native_result", "BLE notifications are unavailable"); return this.#api.addListener("onNotification", (event) => { if (!isMobileBleGattNotificationV1(event)) throw new MobileBleGattNativeAdapterError("invalid_native_result", "BLE notification is invalid"); listener(event); }); }
  private requireHandle(): string { if (!this.#handle) throw new MobileBleGattNativeAdapterError("device_offline", "BLE connection is not open"); return this.#handle; }
}

function parseJsonArray<T>(raw: string, guard: (value: unknown) => value is T, label: string): readonly T[] { let value: unknown; try { value = JSON.parse(raw); } catch (error) { throw new MobileBleGattNativeAdapterError("invalid_native_result", `BLE ${label} result is not JSON`, { cause: error }); } if (!Array.isArray(value) || !value.every(guard)) throw new MobileBleGattNativeAdapterError("invalid_native_result", `BLE ${label} result is invalid`); return value; }
function canonicalBase64(value: string): string { if (typeof value !== "string" || value.length === 0 || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/u.test(value)) throw new MobileBleGattNativeAdapterError("invalid_native_result", "BLE native payload is not canonical Base64"); return value; }
function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
