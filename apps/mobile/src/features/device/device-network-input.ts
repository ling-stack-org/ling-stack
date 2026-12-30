export function numberInRange(value: string, minimum: number, maximum: number, label: string): number {
  const text = value.trim();
  const number = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${label}需要填写 ${minimum}–${maximum} 之间的整数。`);
  }
  return number;
}

export function deviceHost(value: string): string {
  const host = value.trim();
  if (!host || host.length > 253 || !/^[a-zA-Z0-9.-]+$/.test(host)
    || !host.replace(/\.$/, "").split(".").every(label => /^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label))) {
    throw new Error("请填写单个设备的 IPv4 地址或主机名。");
  }
  return host.toLowerCase();
}
