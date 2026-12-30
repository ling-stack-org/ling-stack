import { requireNativeModule } from "expo";

export interface LingDeviceBleNotification {
  readonly handle: string;
  readonly serviceUuid: string;
  readonly characteristicUuid: string;
  readonly valueBase64: string;
}

export interface LingDeviceBleSubscription {
  remove(): void;
}

export interface NativeLingDeviceBleModule {
  scan(serviceUuid: string | null, timeoutMs: number): Promise<string>;
  open(peripheralId: string, timeoutMs: number): Promise<string>;
  discover(handle: string, timeoutMs: number): Promise<string>;
  read(handle: string, serviceUuid: string, characteristicUuid: string, timeoutMs: number): Promise<string>;
  write(
    handle: string,
    serviceUuid: string,
    characteristicUuid: string,
    payloadBase64: string,
    withResponse: boolean,
    timeoutMs: number,
  ): Promise<void>;
  subscribe(handle: string, serviceUuid: string, characteristicUuid: string, timeoutMs: number): Promise<void>;
  unsubscribe(handle: string, serviceUuid: string, characteristicUuid: string, timeoutMs: number): Promise<void>;
  close(handle: string): void | Promise<void>;
  addListener(
    eventName: "onNotification",
    listener: (event: LingDeviceBleNotification) => void,
  ): LingDeviceBleSubscription;
}

export default requireNativeModule<NativeLingDeviceBleModule>("LingDeviceBle");
