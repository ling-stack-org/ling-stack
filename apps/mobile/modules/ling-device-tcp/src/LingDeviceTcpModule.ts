import { requireNativeModule } from "expo";

export interface NativeLingDeviceTcpModule {
  open(host: string, port: number, timeoutMs: number): Promise<string>;
  openWired(host: string, port: number, timeoutMs: number): Promise<string>;
  openTls?(host: string, port: number, timeoutMs: number, certificateSha256: string): Promise<string>;
  openWiredTls?(host: string, port: number, timeoutMs: number, certificateSha256: string): Promise<string>;
  request(handle: string, payloadBase64: string, timeoutMs: number, framing?: "modbus_tcp" | "idle"): Promise<string>;
  close(handle: string): Promise<void>;
}

export default requireNativeModule<NativeLingDeviceTcpModule>("LingDeviceTcp");
