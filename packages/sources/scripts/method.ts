// Print the method object (canonical JSON) and its sha256 method_hash.
//   bun run scripts/method.ts          -> hash only
//   bun run scripts/method.ts --json   -> canonical JSON, then the hash
import { canonical } from "../src/canonical";
import { METHOD_ID, methodHash, methodObject } from "../src/method";

if (process.argv.includes("--json")) console.log(canonical(methodObject()));
console.log(`${METHOD_ID} method_hash ${methodHash()}`);
