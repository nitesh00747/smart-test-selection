// src/node.ts
import { writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { Session } from "node:inspector/promises";
if (process.env.TIA_RECORD === "1") {
  const session = new Session();
  session.connect();
  await session.post("Profiler.enable");
  await session.post("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
  const take = async () => {
    const { result } = await session.post("Profiler.takePreciseCoverage");
    return result.filter((s) => s.url.startsWith("file:") && !s.url.includes("/node_modules/"));
  };
  const control = createServer(async (req, res) => {
    try {
      if (req.method === "POST" && req.url === "/coverage") {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(await take()));
        return;
      }
      res.writeHead(req.url === "/health" ? 200 : 404, { "content-type": "application/json" });
      res.end(JSON.stringify({ tia: true }));
    } catch (e) {
      res.writeHead(500);
      res.end(String(e));
    }
  });
  control.listen(Number(process.env.TIA_CONTROL_PORT ?? 9339), "127.0.0.1", () => {
    const address = control.address();
    const url = `http://127.0.0.1:${typeof address === "object" && address ? address.port : ""}`;
    process.stderr.write(`tia: coverage control at ${url}
`);
    if (process.env.TIA_CONTROL_FILE) writeFileSync(process.env.TIA_CONTROL_FILE, url);
  });
  control.unref();
  control.on("error", (e) => process.stderr.write(`tia: coverage control could not start: ${e.message}
`));
}
