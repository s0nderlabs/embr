// Regenerates src/generated from idl/embr.json (Codama, @solana/kit client).
import { rootNodeFromAnchor } from "@codama/nodes-from-anchor";
import { renderVisitor } from "@codama/renderers-js";
import { createFromRoot } from "codama";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const idl = JSON.parse(readFileSync(join(root, "idl", "embr.json"), "utf8"));
const codama = createFromRoot(rootNodeFromAnchor(idl));
await codama.accept(renderVisitor(root, { generatedFolder: "src/generated", formatCode: false, syncPackageJson: false, deleteFolderBeforeRendering: true }));
console.log("generated", idl.instructions.length, "instructions");
