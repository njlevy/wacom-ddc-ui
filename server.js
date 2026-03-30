const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const PORT = 3333;
const M1DDC = "/opt/homebrew/bin/m1ddc";

function ddc(args) {
  return new Promise((resolve, reject) => {
    execFile(M1DDC, args, { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(stdout.trim());
    });
  });
}

const CONTROLS = ["luminance", "contrast", "volume", "red", "green", "blue"];
// m1ddc max returns -1 for color gains; luminance/contrast/volume are 0-100
const KNOWN_MAX = { luminance: 100, contrast: 100, volume: 100, red: 255, green: 255, blue: 255 };

async function handleApi(req, res) {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  res.setHeader("Content-Type", "application/json");

  try {
    if (url.pathname === "/api/status") {
      const results = {};
      for (const ctrl of CONTROLS) {
        const current = await ddc(["get", ctrl]).then(Number);
        results[ctrl] = { current, max: KNOWN_MAX[ctrl] };
      }
      res.end(JSON.stringify(results));
    } else if (url.pathname === "/api/set") {
      const ctrl = url.searchParams.get("ctrl");
      const val = url.searchParams.get("val");
      if (!CONTROLS.includes(ctrl) || val == null) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: "bad params" }));
      }
      const max = KNOWN_MAX[ctrl] || 255;
      const n = Math.max(0, Math.min(max, parseInt(val, 10)));
      await ddc(["set", ctrl, String(n)]);
      const current = await ddc(["get", ctrl]).then(Number);
      res.end(JSON.stringify({ ctrl, current }));
    } else {
      res.statusCode = 404;
      res.end(JSON.stringify({ error: "not found" }));
    }
  } catch (e) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: e.message }));
  }
}

const server = http.createServer((req, res) => {
  if (req.url.startsWith("/api/")) return handleApi(req, res);

  const htmlPath = path.join(__dirname, "index.html");
  fs.readFile(htmlPath, (err, data) => {
    if (err) {
      res.statusCode = 500;
      return res.end("error reading index.html");
    }
    res.setHeader("Content-Type", "text/html");
    res.end(data);
  });
});

const PORTS = [3333, 3334, 3335, 3336, 3337];
function tryListen(ports) {
  const port = ports[0];
  if (!port) { console.error("All ports in use"); process.exit(1); }
  server.listen(port, () => {
    console.log(`PORT=${port}`);
    console.log(`Wacom DDC/CI UI running at http://localhost:${port}`);
  });
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      server.removeAllListeners("error");
      tryListen(ports.slice(1));
    } else { throw err; }
  });
}
tryListen(PORTS);
