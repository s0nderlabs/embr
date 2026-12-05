// The live address book lives in a writable state dir, seeded from the read-only committed book.
import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBook, updateBook } from "../src/addresses";

describe("address book", () => {
  test("first write seeds from the committed book and never touches it", () => {
    const dir = mkdtempSync(join(tmpdir(), "embr-book-"));
    const seed = join(dir, "seed.json");
    const live = join(dir, "state", "nested", "addresses.devnet.json");
    const seedText = JSON.stringify({ cluster: "devnet", program: "p", phoenix: "x", keys: { admin: "A" }, gpus: {}, demo: { months: {} }, sigs: {} });
    writeFileSync(seed, seedText);

    expect(loadBook(live, seed).keys.admin).toBe("A"); // read falls back to the seed
    updateBook((b) => (b.sigs.x = "s1"), live, seed); // creates the state dir
    expect(readFileSync(seed, "utf8")).toBe(seedText);
    const b = loadBook(live, seed);
    expect(b.keys.admin).toBe("A");
    expect(b.sigs.x).toBe("s1");

    updateBook((b) => (b.sigs.y = "s2"), live, seed); // later writes build on the live copy
    expect(loadBook(live, seed).sigs).toEqual({ x: "s1", y: "s2" });
  });

  test("no live file and no seed gives an empty book", () => {
    const dir = mkdtempSync(join(tmpdir(), "embr-book-"));
    expect(loadBook(join(dir, "none.json"), null).demo.months).toEqual({});
  });
});
