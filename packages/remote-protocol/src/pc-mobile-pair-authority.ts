export interface PcMobilePairingV1 {
  readonly gatewayOrigin: string;
  readonly gatewayId: string;
  readonly gatewayFingerprint: string;
  readonly deviceId: string;
  readonly deviceFingerprint: string;
  readonly deviceEpoch: number;
}

export interface PcMobilePairAuthorityV1 {
  readonly role: "pc" | "mobile";
  readonly revocation?: AbortSignal;
  read(): PcMobilePairingV1 | undefined;
  sign(bytes: Uint8Array): Promise<string>;
  verifyPeer(bytes: Uint8Array, signature: string): Promise<boolean>;
}
