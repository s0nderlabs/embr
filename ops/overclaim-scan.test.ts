import { describe, expect, test } from "bun:test";
import { clauseTail, scanText } from "./overclaim-scan";

const rules = (line: string) => scanText("t.md", line, true).map((h) => h.rule).sort();

describe("negation is scoped to the clause", () => {
  test("a negation in an earlier clause does not clear a later claim", () => {
    expect(rules("No liquidations, guaranteed daily profit for every holder.")).toEqual(["guarantee", "profit"]);
    expect(rules("Not just a demo: it is trustless.")).toEqual(["trustless"]);
    expect(rules("No margin calls but guaranteed payouts")).toEqual(["guarantee"]);
    expect(rules("Nothing to sign; profits every day")).toEqual(["profit"]);
  });

  test("an honest negation in the same clause clears the match", () => {
    expect(rules("The index is not trustless.")).toEqual([]);
    expect(rules("Devnet only, test dollars only. Never real USDC.")).toEqual([]);
    expect(rules("Prices of $3.83 are not guaranteed")).toEqual([]);
    expect(rules("embr is not on mainnet")).toEqual([]);
  });

  test("clauseTail cuts at the last boundary but keeps decimals", () => {
    expect(clauseTail("No liquidations, ")).toBe(" ");
    expect(clauseTail("a $3.83 price is not ")).toBe("a $3.83 price is not ");
    expect(clauseTail("fine but no ")).toBe(" no ");
  });
});

describe("mainnet exemption covers only the id right after the word", () => {
  test("a mainnet claim with an address elsewhere on the line is a hit", () => {
    expect(rules("Live on mainnet at embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj today.")).toEqual(["mainnet"]);
    expect(rules("embr is live on mainnet: `embrSmoGhKDBzPeb1PQgodoVXu2yPgfTkdqYLLuwgbj`")).toEqual(["mainnet"]);
    expect(rules("Our PDA `Hn1GnQLDtkzyrf9xXSNqrvGPhJXaTwjEmK7gbv1AeD2d` works on devnet and mainnet")).toEqual(["mainnet"]);
  });

  test("another project's mainnet id named right after the word is allowed", () => {
    expect(rules("| Chain selector, Solana devnet | `16423721717087811551` (mainnet `124615329519749607`) |")).toEqual([]);
    expect(rules("(same program id on mainnet, state `jhCjuD4Z3V7HeSUChMRpkRwpw6B9yC63mxDMv8SdLNX`)")).toEqual([]);
    expect(rules("| Keystone forwarder, mainnet | `GFrSSvQXaVGkc6Nrr8y2msie6pivJkR1s2EnDk4et294` |")).toEqual([]);
  });
});

test("the overclaim-ok marker clears a line", () => {
  expect(rules("guaranteed <!-- overclaim-ok -->")).toEqual([]);
});

describe("APR vs the month April", () => {
  test("a rate is a hit, a month in a date is not", () => {
    expect(rules("Earn 12% APR on your Short.")).toEqual(["yield"]);
    expect(rules("Stake for the best APY")).toEqual(["yield"]);
    expect(rules('{ "name": "Gemini 4", "out": "Apr 2026" }')).toEqual([]);
    expect(rules("Released Apr 20, 2026.")).toEqual([]);
  });
});
