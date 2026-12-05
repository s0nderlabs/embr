import { describe, expect, test } from "bun:test";
import { canonical, hashOf } from "../src/canonical";
import { sha256Hex } from "../src/hash";

describe("canonical JSON", () => {
  const obj = { b: [3, { z: null, a: true }], a: 'H100 \u00ae caf\u00e9 "q" \\ \n', n: -5, e: {} };

  test("matches an independent implementation byte for byte (python json.dumps sort_keys, compact, ensure_ascii)", () => {
    const want = '{"a":"H100 \\u00ae caf\\u00e9 \\"q\\" \\\\ \\n","b":[3,{"a":true,"z":null}],"e":{},"n":-5}';
    expect(canonical(obj)).toBe(want);
    expect(hashOf(obj)).toBe("289974d755d687cbff6ae6cd5b08c323e4605193ce893c5e03dc2b50b93d76c7");
  });

  test("key order of the input does not matter", () => {
    const shuffled = { n: -5, e: {}, a: obj.a, b: [3, { a: true, z: null }] };
    expect(canonical(shuffled)).toBe(canonical(obj));
    expect(hashOf(shuffled)).toBe(hashOf(obj));
  });

  test("output is pure printable ASCII with no whitespace outside strings", () => {
    const s = canonical({ x: "tab\there", y: "\u20ac\u{1f600}", z: [1, 2] });
    expect(/^[\x20-\x7e]*$/.test(s)).toBe(true);
    expect(s).toBe('{"x":"tab\\there","y":"\\u20ac\\ud83d\\ude00","z":[1,2]}');
    expect(JSON.parse(s)).toEqual({ x: "tab\there", y: "\u20ac\u{1f600}", z: [1, 2] });
  });

  test("floats, NaN, Infinity, bigint and functions are refused", () => {
    expect(() => canonical({ v: 1.5 })).toThrow();
    expect(() => canonical({ v: NaN })).toThrow();
    expect(() => canonical({ v: Infinity })).toThrow();
    expect(() => canonical({ v: 2 ** 60 })).toThrow();
    expect(() => canonical({ v: 1n })).toThrow();
    expect(() => canonical({ v: () => 1 })).toThrow();
  });

  test("undefined members are dropped, -0 is 0", () => {
    expect(canonical({ a: undefined, b: -0 })).toBe('{"b":0}');
  });

  test("hash is sha256 of the exact bytes and stable across calls", () => {
    const s = canonical(obj);
    expect(hashOf(obj)).toBe(sha256Hex(new TextEncoder().encode(s)));
    for (let i = 0; i < 5; i++) expect(hashOf(JSON.parse(JSON.stringify(obj)))).toBe(hashOf(obj));
  });

  test("round trip: canonical(JSON.parse(canonical(x))) === canonical(x)", () => {
    const s = canonical(obj);
    expect(canonical(JSON.parse(s))).toBe(s);
  });
});
