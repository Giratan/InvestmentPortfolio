const scale = 100_000_000n;
const amountPattern = /^(?:0|[1-9]\d{0,14})(?:\.\d{1,8})?$/;

export function isValidAmount(value: string): boolean {
  return amountPattern.test(value);
}

export function parseScaled(value: string): bigint {
  if (!isValidAmount(value)) {
    throw new Error("Invalid decimal amount.");
  }
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole!) * scale + BigInt(fraction.padEnd(8, "0"));
}

export function scaledToString(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / scale;
  const fraction = (absolute % scale).toString().padStart(8, "0").replace(/0+$/, "");
  const body = fraction.length > 0 ? `${whole}.${fraction}` : `${whole}`;
  return negative ? `-${body}` : body;
}

export function scaledMul(a: bigint, b: bigint): bigint {
  const product = a * b;
  const quotient = product / scale;
  const remainder = product % scale;
  return remainder * 2n >= scale ? quotient + 1n : quotient;
}

export function scaledDiv(a: bigint, b: bigint): bigint {
  if (b === 0n) {
    throw new Error("Division by zero.");
  }
  const dividend = a * scale;
  const quotient = dividend / b;
  const remainder = dividend % b;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const absDivisor = b < 0n ? -b : b;
  return absRemainder * 2n >= absDivisor ? quotient + (dividend >= 0n ? 1n : -1n) : quotient;
}

export function scaledCompare(a: bigint, b: bigint): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
