export const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

export type RandomFill = (buffer: Uint8Array) => Uint8Array;

const defaultFill: RandomFill = (buffer) => crypto.getRandomValues(buffer);

// Largest multiple of the alphabet size that fits in a byte; bytes above it are
// rejected so every character is equally likely (no modulo bias).
const ACCEPT_BELOW = 256 - (256 % ID_ALPHABET.length);

export function randomId(length: number, fill: RandomFill = defaultFill): string {
  if (!Number.isInteger(length) || length < 1) throw new RangeError(`Invalid ID length: ${length}`);
  let out = "";
  const buffer = new Uint8Array(length * 2);
  while (out.length < length) {
    fill(buffer);
    for (const byte of buffer) {
      if (byte >= ACCEPT_BELOW) continue;
      out += ID_ALPHABET[byte % ID_ALPHABET.length];
      if (out.length === length) break;
    }
  }
  return out;
}

export class IdSpaceExhaustedError extends Error {
  constructor(length: number, attempts: number) {
    super(`Could not find a free ${length}-character task ID after ${attempts} attempts. Increase the ID length.`);
    this.name = "IdSpaceExhaustedError";
  }
}

/** Generates an ID for which `isTaken` returns false, retrying on collisions. */
export function generateUniqueId(
  length: number,
  isTaken: (id: string) => boolean,
  fill: RandomFill = defaultFill,
  maxAttempts = 1000,
): string {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const id = randomId(length, fill);
    if (!isTaken(id)) return id;
  }
  throw new IdSpaceExhaustedError(length, maxAttempts);
}
