import { requireNativeModule } from "expo";

export interface NativeLingDeviceUdpModule {
  open(host: string, port: number, timeoutMs: number): Promise<string>;
  openWired(host: string, port: number, timeoutMs: number): Promise<string>;
  request(handle: string, payloadBase64: string, timeoutMs: number): Promise<string>;
  close(handle: string): Promise<void>;
}

export default requireNativeModule<NativeLingDeviceUdpModule>("LingDeviceUdp");
