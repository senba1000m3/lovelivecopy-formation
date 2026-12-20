import { execFile, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, delimiter } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const pipeline = join(root, "../pipeline");
const port = 18763;
const host = "127.0.0.1";
const origin = `http://${host}:${port}`;
const open = !process.argv.includes("--no-open");
process.chdir(root);

function run(cmd, args, quiet = false) {
  const result = spawnSync(cmd, args, { stdio: quiet ? "ignore" : "inherit", windowsHide: true });
  if (result.status !== 0 && !quiet) throw new Error(`Cannot run ${cmd}: ${result.error?.message ?? result.status}`);
  return result.status === 0;
}

function preparePython() {
  const python = dir => join(pipeline, dir, "Scripts/python.exe");
  const ready = exe => existsSync(exe) && run(exe, ["-c", "import numpy, scipy"], true);
  const normal = python(".venv");
  if (ready(normal)) {
    process.env.PATH = dirname(normal) + delimiter + process.env.PATH;
    if (run("ffmpeg", ["-version"], true) && run("yt-dlp", ["--version"], true)) return normal;
  }
  const exe = python(".venv-sync");
  if (!existsSync(exe)) {
    if (!run("uv", ["--version"], true)) throw new Error("Install uv first: winget install astral-sh.uv");
    run("uv", ["venv", "--python", "3.12", dirname(dirname(exe))]);
  }
  process.env.PATH = dirname(exe) + delimiter + process.env.PATH;
  if (!ready(exe) || !run(exe, ["-c", "import imageio_ffmpeg, yt_dlp"], true)) {
    run("uv", ["pip", "install", "--python", exe, "numpy<2", "scipy", "imageio-ffmpeg", "yt-dlp"]);
  }
  return exe;
}

function api(python) {
  let busy = false;
  return {
    name: "formation-local-audio",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== "/api/sync") return next();
        const send = (status, data) => {
          res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
          res.end(JSON.stringify(data));
        };
        if (req.headers.host !== `${host}:${port}`) return send(403, {});
        if (req.method === "GET") return send(200, { service: "formation-sync" });
        if (req.method !== "POST" || req.headers.origin !== origin ||
            req.headers["content-type"]?.split(";")[0] !== "application/json") return send(403, {});
        const length = Number(req.headers["content-length"]);
        if (!(length > 0 && length <= 4096)) return send(400, { error: "URLを確認してください。" });
        const parts = [];
        req.on("data", chunk => parts.push(chunk));
        req.on("end", () => {
          const body = Buffer.concat(parts);
          try { JSON.parse(body.toString()); } catch { return send(400, { error: "入力を確認してください。" }); }
          if (busy) return send(429, { error: "別の映像を解析中です。" });
          busy = true;
          const child = execFile(python, [join(pipeline, "sync_server.py"), "--once"],
            { timeout: 360000, windowsHide: true, env: { ...process.env, PYTHONUTF8: "1" } },
            (error, stdout, stderr) => {
              busy = false;
              if (error) {
                if (stderr) console.error(stderr);
                return send(500, { error: "解析に失敗しました。解析環境を確認してください。" });
              }
              const [status, data] = JSON.parse(stdout);
              send(status, data);
            });
          child.stdin.on("error", () => {});
          child.stdin.end(body);
        });
      });
    },
  };
}

const running = await fetch(origin + "/api/sync", { signal: AbortSignal.timeout(1200) })
  .then(res => res.json()).then(data => data.service === "formation-sync").catch(() => false);
if (running) {
  console.log("Formation Studio is already running at", origin);
  if (open) run("cmd.exe", ["/d", "/c", "start", "", origin]);
} else {
  if (!existsSync(join(root, "node_modules/vite/package.json"))) run("cmd.exe", ["/d", "/c", "npm ci --no-audit --no-fund"]);
  const python = preparePython();
  const { createServer } = await import("vite");
  const server = await createServer({
    base: "/", plugins: [api(python)],
    server: { host, port, strictPort: true, open, allowedHosts: [host], cors: false },
  });
  await server.listen();
  server.printUrls();
}
