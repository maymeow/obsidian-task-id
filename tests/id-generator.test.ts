import { describe, expect, it } from "vitest";
import { generateUniqueId, ID_ALPHABET, IdSpaceExhaustedError, randomId, type RandomFill } from "../src/services/id-generator";

/** Deterministic fill that returns the given byte sequence, repeating. */
function sequenceFill(bytes: number[]): RandomFill {
  let i = 0;
  return (buf) => {
    for (let j = 0; j < buf.length; j++) buf[j] = bytes[i++ % bytes.length];
    return buf;
  };
}

describe("randomId", () => {
  it("produces IDs of the requested length from the allowed alphabet", () => {
    for (const len of [1, 4, 6, 8, 32]) {
      const id = randomId(len);
      expect(id).toHaveLength(len);
      expect(id).toMatch(/^[a-z0-9]+$/);
    }
  });

  it("rejects biased bytes (>= 252)", () => {
    expect(randomId(3, sequenceFill([255, 252, 0, 253, 1, 35]))).toBe("ab9");
  });

  it("covers the whole alphabet", () => {
    const seen = new Set(randomId(5000));
    expect(seen.size).toBe(ID_ALPHABET.length);
  });

  it("rejects invalid lengths", () => {
    expect(() => randomId(0)).toThrow(RangeError);
  });
});

describe("generateUniqueId", () => {
  it("regenerates on collision", () => {
    // randomId(2) consumes a 4-byte buffer per attempt: "aa", then "bb".
    const fill = sequenceFill([0, 0, 9, 9, 1, 1, 9, 9]);
    const id = generateUniqueId(2, (c) => c === "aa", fill);
    expect(id).toBe("bb");
  });

  it("throws when the ID space is exhausted", () => {
    expect(() => generateUniqueId(1, () => true, undefined, 50)).toThrow(IdSpaceExhaustedError);
  });

  it("never returns a taken ID across many generations", () => {
    const taken = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const id = generateUniqueId(3, (c) => taken.has(c));
      expect(taken.has(id)).toBe(false);
      taken.add(id);
    }
  });
});
