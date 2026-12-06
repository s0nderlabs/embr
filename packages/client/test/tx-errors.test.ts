import { describe, expect, test } from "bun:test";
import { describeWalletError } from "../src/tx";

describe("describeWalletError", () => {
  test("Error keeps its message", () => expect(describeWalletError(new Error("boom"))).toBe("boom"));
  test("plain object with message and code (Solflare style)", () =>
    expect(describeWalletError({ code: -32003, message: "Transaction rejected" })).toBe("Transaction rejected (code -32003)"));
  test("nested error object", () => expect(describeWalletError({ error: { message: "User closed the popup" } })).toBe("User closed the popup"));
  test("unknown object never prints [object Object]", () => expect(describeWalletError({ foo: 1 })).toBe('{"foo":1}'));
  test("string passes through", () => expect(describeWalletError("nope")).toBe("nope"));
});
