// Parser edge cases on tiny hand-made excerpts (a few rows each, written for these tests).

import { describe, expect, test } from "bun:test";
import { CLOUD_INFO } from "../src/clouds";
import { safeParse } from "../src/parse";
import { civo } from "../src/parsers/civo";
import { coreweave } from "../src/parsers/coreweave";
import { hyperstack } from "../src/parsers/hyperstack";
import { lambda } from "../src/parsers/lambda";
import { nebius } from "../src/parsers/nebius";
import { verda } from "../src/parsers/verda";
import { CLOUDS } from "../src/types";
import { fixture, view } from "./helpers";

const PAD = 60_000;
const at = (iso: string) => Date.parse(iso) / 1000;

describe("verda", () => {
  test("8x row, 1x fallback, CC rows excluded, cent half up", () => {
    // H100 8x 44.50/8 = 5.5625 -> 5.56 ; H200 has only 1x 7.402 -> 7.40 ; B200 8x 83.52/8 = 10.44
    expect(view(safeParse(verda, fixture("verda.json")))).toEqual({ H100: "5.56", H200: "7.40", B200: "10.44" });
  });
  test("parking page and empty body are fetch failures", () => {
    const parking = "<!doctype html><html><head><title>Cloudflare Registrar</title></head><body>suspended</body></html>";
    expect(view(safeParse(verda, parking))).toEqual({ H100: "FETCH_FAILED", H200: "FETCH_FAILED", B200: "FETCH_FAILED" });
    expect(safeParse(verda, "").H100.state).toBe("FETCH_FAILED");
    expect(safeParse(verda, "[oops").H100.state).toBe("FETCH_FAILED");
  });
  test("disagreeing rows of the same size are refused", () => {
    const rows = JSON.parse(fixture("verda.json"));
    rows.push({ instance_type: "8H100.80S.999V", model: "H100", currency: "usd", price_per_hour: "48.00", gpu: { number_of_gpus: 8 } });
    expect(safeParse(verda, JSON.stringify(rows)).H100.state).toBe("LAYOUT_CHANGED");
  });
  test("json without the expected fields is a layout change", () => {
    expect(safeParse(verda, JSON.stringify([{ a: 1 }])).H100.state).toBe("LAYOUT_CHANGED");
    expect(safeParse(verda, JSON.stringify({ data: [] })).H100.state).toBe("LAYOUT_CHANGED");
  });
  test("non-usd currency is a bad value", () => {
    const rows = JSON.parse(fixture("verda.json")).map((r: { currency: string }) => ({ ...r, currency: "eur" }));
    expect(safeParse(verda, JSON.stringify(rows)).H100.state).toBe("BAD_VALUE");
  });
});

describe("nebius", () => {
  const body = fixture("nebius.md") + "\n" + "<!-- filler -->\n".repeat(200);
  test("three layouts in one page; dated block chosen by fetch time; preemptible skipped", () => {
    expect(view(safeParse(nebius, body, { at: at("2026-10-12T12:00:00Z") }))).toEqual({ H100: "4.50", H200: "5.40", B200: "8.50" });
    expect(safeParse(nebius, body, { at: at("2026-10-03T00:00:00Z") }).H100.value_u).toBe(4_400_000);
    expect(safeParse(nebius, body, { at: at("2026-09-30T23:59:59Z") }).H100.value_u).toBe(3_850_000);
    // 00:00 UTC of Oct 8 is the first second of the new block
    expect(safeParse(nebius, body, { at: at("2026-10-08T00:00:00Z") }).H100.value_u).toBe(4_500_000);
    expect(safeParse(nebius, body, { at: at("2026-10-07T23:59:59Z") }).H100.value_u).toBe(4_400_000);
  });
  test("platform sections that disagree are refused", () => {
    const b = body.replace("| NVIDIA\u00ae B200 NVLink | \\$8.50 | 1 GPU hour |\n\n####", "| NVIDIA\u00ae B200 NVLink | \\$8.60 | 1 GPU hour |\n\n####");
    expect(b).not.toBe(body);
    const r = safeParse(nebius, b, { at: at("2026-10-12T12:00:00Z") });
    expect(r.B200.state).toBe("LAYOUT_CHANGED");
    expect(r.B200.reason).toBe("rows disagree: B200 platforms");
    expect(r.H100.state).toBe("OK");
  });
  test("a renamed on-demand row is refused, not guessed", () => {
    const b = body.replace("| NVIDIA\u00ae H200 NVLink | \\$5.40", "| NVIDIA\u00ae H200 SXM | \\$5.40");
    const r = safeParse(nebius, b, { at: at("2026-10-12T12:00:00Z") });
    expect(r.H200.state).toBe("LAYOUT_CHANGED");
    expect(r.H200.reason).toContain("unknown H200 row name");
  });
  test("no fetch time given: the block in force now, not a refusal", () => {
    expect(view(safeParse(nebius, body))).toEqual({ H100: "4.50", H200: "5.40", B200: "8.50" });
  });
  test("html instead of markdown is a fetch failure; missing title is a layout change", () => {
    expect(safeParse(nebius, "<!doctype html><html>" + "x".repeat(5000)).H100.state).toBe("FETCH_FAILED");
    expect(safeParse(nebius, body.replace("# Compute pricing", "# Something else")).H100.state).toBe("LAYOUT_CHANGED");
  });
});

describe("lambda", () => {
  const body = fixture("lambda.html", { pad: PAD });
  test("8x tab, H200 absent", () => {
    expect(view(safeParse(lambda, body))).toEqual({ H100: "4.59", H200: "NO_ROW", B200: "7.69" });
  });
  test("falls back to the 1x tab only when the 8x tab has no row; PCIe ignored", () => {
    const b = body.replace(/<tr class="row" data-plan="NVIDIA HGX H100">.*?<\/tr>/, "");
    expect(safeParse(lambda, b).H100.value_u).toBe(4_890_000);
  });
  test("an 8x row naming H100 under an unknown name is refused (the Nov 2 rename lesson)", () => {
    const b = body.replaceAll("NVIDIA HGX H100", "NVIDIA HGX H100 NVL");
    expect(safeParse(lambda, b).H100.state).toBe("LAYOUT_CHANGED");
  });
  test("missing tabs is a layout change; tiny body is a fetch failure", () => {
    expect(safeParse(lambda, body.replaceAll(">8x<", ">eight<")).H100.state).toBe("LAYOUT_CHANGED");
    expect(safeParse(lambda, "<html><body>maintenance</body></html>").H100.state).toBe("FETCH_FAILED");
  });
});

describe("coreweave", () => {
  const body = fixture("coreweave.html", { pad: PAD });
  test("North America scope, instance price / GPU count; GB200 is not B200", () => {
    // 49.24 / 8 = 6.155 -> 6.16 (half up)
    expect(view(safeParse(coreweave, body))).toEqual({ H100: "6.16", H200: "NO_ROW", B200: "NO_ROW" });
  });
  test("without region labels the single table is read", () => {
    const b = body.replace(/<h5>.*?NORTH AMERICA.*?<\/h5>/, "").replace(/<h5>.*?EUROPE.*?<\/h5>[\s\S]*<\/body>/, "</body>");
    expect(safeParse(coreweave, b).H100.value_u).toBe(6_160_000);
  });
  test("two unlabelled tables with different prices are refused", () => {
    const b = body.replace(/<h5>.*?<\/h5>/g, "");
    expect(safeParse(coreweave, b).H100.state).toBe("LAYOUT_CHANGED");
  });
  test("region labels without North America is a layout change", () => {
    expect(safeParse(coreweave, body.replace("NORTH AMERICA", "ASIA")).H100.state).toBe("LAYOUT_CHANGED");
  });
});

describe("civo", () => {
  const body = fixture("civo.html", { pad: PAD });
  test("8x row / 8, N/A is NOT_RENTABLE, missing table is NO_ROW", () => {
    expect(view(safeParse(civo, body))).toEqual({ H100: "2.99", H200: "NO_ROW", B200: "NOT_RENTABLE" });
  });
  test("1x row used when there is no 8x row", () => {
    const b = body.replace("8 x NVIDIA H100 - 80GB", "4 x NVIDIA H100 - 80GB");
    expect(safeParse(civo, b).H100.value_u).toBe(2_990_000);
  });
  test("row naming another GPU under the caption is refused", () => {
    const b = body.replace("8 x NVIDIA H100 - 80GB", "8 x NVIDIA H200 - 141GB");
    expect(safeParse(civo, b).H100.state).toBe("LAYOUT_CHANGED");
  });
});

describe("hyperstack", () => {
  const body = fixture("hyperstack.html", { pad: PAD });
  test("on-demand section only; reservation price is never read", () => {
    expect(view(safeParse(hyperstack, body))).toEqual({ H100: "3.84", H200: "NO_ROW", B200: "7.00" });
  });
  test("desktop and mobile copies must agree", () => {
    const b = body.replace('<div class="nxg-badge"><p>$3.84</p>', '<div class="nxg-badge"><p>$3.99</p>');
    expect(safeParse(hyperstack, b).H100.state).toBe("LAYOUT_CHANGED");
  });
  test("no on-demand heading is a layout change", () => {
    expect(safeParse(hyperstack, body.replace("On-Demand GPU Pricing", "GPU Pricing")).H100.state).toBe("LAYOUT_CHANGED");
  });
});

describe("parsers never throw", () => {
  const junk = [
    "",
    "null",
    "{}",
    "[]",
    "[null,1,\"x\"]",
    "<html>" + "<div>".repeat(5000),
    "\u0000\u0001\u0002",
    "# Compute pricing\n#### NVIDIA H100 NVLink\n> [tab] USD\n> | **Item - from Smarch 99, 2026** | x |\n",
    "<!doctype html><html><body>" + "x".repeat(70_000) + "<caption>NVIDIA H100 SXM GPU pricing</caption><tr><div class=\"product-detail\">8 x NVIDIA H100</div></tr>",
  ];
  for (const c of CLOUDS) {
    test(c, () => {
      for (const j of junk) {
        const r = safeParse(CLOUD_INFO[c].parser, j);
        for (const g of ["H100", "H200", "B200"] as const) {
          expect(typeof r[g].state).toBe("string");
          if (r[g].state !== "OK") expect(r[g].value_u).toBe(0);
        }
      }
      // random bytes
      let seed = 7;
      for (let i = 0; i < 50; i++) {
        let s = "";
        for (let k = 0; k < 500; k++) {
          seed = (seed * 1103515245 + 12345) % 2147483648;
          s += String.fromCharCode(seed % 128);
        }
        expect(() => safeParse(CLOUD_INFO[c].parser, s)).not.toThrow();
      }
    });
  }
});
