// launchd entry point: `bun ops/launchd/run.ts <script.sh> [args]` runs the script with /bin/bash.
// Why: launchd jobs start without access to ~/Documents (macOS privacy, "Operation not permitted"
// for /bin/bash), while bun has it; a child process inherits bun's access.
const [script, ...rest] = process.argv.slice(2);
if (!script) {
  console.error("usage: bun ops/launchd/run.ts <script.sh> [args]");
  process.exit(2);
}
const p = Bun.spawn(["/bin/bash", script, ...rest], { stdout: "inherit", stderr: "inherit", stdin: "ignore", env: process.env });
process.exit(await p.exited);
