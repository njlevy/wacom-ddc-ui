const http = require("http");
const fs = require("fs");
const path = require("path");
const { execFile, spawn } = require("child_process");

const M1DDC = "/opt/homebrew/bin/m1ddc";
const DISPLAY_CTL = path.join(__dirname, "display-ctl");

// --- DDC controls (brightness, contrast, volume via m1ddc) ---

const DDC_CONTROLS = ["luminance", "contrast", "volume"];
const DDC_MAX = { luminance: 100, contrast: 100, volume: 100 };

function ddc(args) {
  return new Promise((resolve, reject) => {
    execFile(M1DDC, args, { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(stdout.trim());
    });
  });
}

// --- Color/gamma controls (via CoreGraphics display-ctl helper) ---
// macOS resets gamma tables between processes, so we keep a persistent
// child process that holds the gamma state and applies it.

let colorState = { red: 100, green: 100, blue: 100, gamma: 1.0 };
let cintiqDisplayID = null;

function displayCtl(args) {
  return new Promise((resolve, reject) => {
    execFile(DISPLAY_CTL, args, { timeout: 5000 }, (err, stdout, stderr) => {
      if (err) return reject(new Error(stderr || err.message));
      resolve(stdout.trim());
    });
  });
}

// Keep gamma alive: macOS can reset gamma on display wake, etc.
// Re-apply our state every 5 seconds via a persistent helper process.
let gammaKeeper = null;

function startGammaKeeper() {
  if (!cintiqDisplayID) return;
  if (gammaKeeper) gammaKeeper.kill();

  // Spawn a swift process that stays alive and re-applies gamma
  const script = `
import CoreGraphics
import Foundation

let d: CGDirectDisplayID = ${cintiqDisplayID}
let stdin = FileHandle.standardInput

while true {
    guard let line = readLine() else { break }
    guard let data = line.data(using: .utf8),
          let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
        print("error"); fflush(stdout)
        continue
    }
    let r = CGGammaValue((obj["red"] as? Double ?? 100.0) / 100.0)
    let g = CGGammaValue((obj["green"] as? Double ?? 100.0) / 100.0)
    let b = CGGammaValue((obj["blue"] as? Double ?? 100.0) / 100.0)
    let gamma = CGGammaValue(obj["gamma"] as? Double ?? 1.0)
    let err = CGSetDisplayTransferByFormula(d, 0, r, gamma, 0, g, gamma, 0, b, gamma)
    print(err.rawValue == 0 ? "ok" : "err"); fflush(stdout)
}
`;

  gammaKeeper = spawn("swift", ["-e", script], { stdio: ["pipe", "pipe", "pipe"] });
  gammaKeeper.on("exit", () => { gammaKeeper = null; });
  gammaKeeper.stderr.on("data", (d) => process.stderr.write(d));

  // Apply current state
  applyColor();
}

function applyColor() {
  if (!gammaKeeper || !gammaKeeper.stdin.writable) return;
  gammaKeeper.stdin.write(JSON.stringify(colorState) + "\n");
}

// Re-apply gamma periodically to survive display sleep/wake
setInterval(() => { applyColor(); }, 5000);

async function init() {
  // Find the Cintiq display ID
  const displays = JSON.parse(await displayCtl(["list"]));
  // Cintiq Pro 16 is 2560x1440 native, scaled to 1280x720
  const cintiq = displays.find(d => d.width === 1280 && d.height === 720) || displays[0];
  if (cintiq) {
    cintiqDisplayID = cintiq.id;
    console.log(`Found Cintiq display ID: ${cintiqDisplayID}`);
    startGammaKeeper();
  } else {
    console.warn("No external display found for color controls");
  }
}

// --- API ---

async function handleApi(req, res) {
  const url = new URL(req.url, "http://localhost");
  res.setHeader("Content-Type", "application/json");

  try {
    if (url.pathname === "/api/status") {
      const results = {};
      for (const ctrl of DDC_CONTROLS) {
        const current = await ddc(["get", ctrl]).then(Number);
        results[ctrl] = { current, max: DDC_MAX[ctrl] };
      }
      // Color and gamma from our state
      results.red = { current: colorState.red, max: 100 };
      results.green = { current: colorState.green, max: 100 };
      results.blue = { current: colorState.blue, max: 100 };
      results.gamma = { current: colorState.gamma, max: 3.0, min: 0.2, step: 0.01 };
      res.end(JSON.stringify(results));

    } else if (url.pathname === "/api/set") {
      const ctrl = url.searchParams.get("ctrl");
      const val = url.searchParams.get("val");
      if (!ctrl || val == null) {
        res.statusCode = 400;
        return res.end(JSON.stringify({ error: "bad params" }));
      }

      if (DDC_CONTROLS.includes(ctrl)) {
        const max = DDC_MAX[ctrl];
        const n = Math.max(0, Math.min(max, parseInt(val, 10)));
        await ddc(["set", ctrl, String(n)]);
        const current = await ddc(["get", ctrl]).then(Number);
        res.end(JSON.stringify({ ctrl, current }));
      } else if (["red", "green", "blue"].includes(ctrl)) {
        const n = Math.max(0, Math.min(100, parseInt(val, 10)));
        colorState[ctrl] = n;
        applyColor();
        res.end(JSON.stringify({ ctrl, current: n }));
      } else if (ctrl === "gamma") {
        const n = Math.max(0.2, Math.min(3.0, parseFloat(val)));
        colorState.gamma = Math.round(n * 100) / 100;
        applyColor();
        res.end(JSON.stringify({ ctrl, current: colorState.gamma }));
      } else {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "unknown control" }));
      }

    } else if (url.pathname === "/api/reset-color") {
      colorState = { red: 100, green: 100, blue: 100, gamma: 1.0 };
      applyColor();
      res.end(JSON.stringify(colorState));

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

init().then(() => tryListen(PORTS));
