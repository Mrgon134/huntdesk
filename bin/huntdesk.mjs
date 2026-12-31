#!/usr/bin/env node
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

function argValue(args, name, fallback) {
  const index = args.indexOf(name);
  if (index === -1) return fallback;
  return args[index + 1] ?? fallback;
}

function printHelp() {
  console.log(`HuntDesk

  huntdesk serve [--port 3000] [--prod]
  huntdesk fresh
  huntdesk scan --lab
  huntdesk scan --url <program-or-domain>
  huntdesk scan --url <program-or-domain> --i-am-authorized
  huntdesk hunt --overnight --hours 8 --i-am-authorized <program-url>

No login. Keys stay on this computer. The browser UI is the main experience.`);
}

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port }, () => {
      socket.end();
      resolve(true);
    });
    socket.on("error", () => resolve(false));
  });
}

async function waitForPort(port, timeoutMs = 45000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await portOpen(port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  return false;
}

function openBrowser(url) {
  const platform = process.platform;
  if (platform === "darwin") spawn("open", [url], { stdio: "ignore", detached: true }).unref();
  else if (platform === "win32") spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true }).unref();
  else spawn("xdg-open", [url], { stdio: "ignore", detached: true }).unref();
}

function runTs(args) {
  let tsxCli;
  try {
    tsxCli = require.resolve("tsx/cli");
  } catch {
    console.error("Install dependencies first: npm install");
    process.exit(1);
  }
  const child = spawn(process.execPath, [tsxCli, path.join(root, "cli/run.ts"), ...args], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  child.on("exit", (code) => process.exit(code ?? 1));
}

async function serve(args) {
  const port = Number(argValue(args, "--port", "3000"));
  const prod = args.includes("--prod");
  const url = `http://127.0.0.1:${port}`;

  if (await portOpen(port)) {
    console.log(`HuntDesk is already running at ${url}`);
    openBrowser(url);
    return;
  }

  const nextBin = require.resolve("next/dist/bin/next");
  const nextArgs = prod ? ["start", "-p", String(port)] : ["dev", "-p", String(port)];
  console.log(`Starting HuntDesk at ${url}`);
  console.log("No account needed. Paste keys in Settings; they stay in this browser.");
  const child = spawn(process.execPath, [nextBin, ...nextArgs], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });

  const ready = await waitForPort(port);
  if (ready) {
    console.log(`Open ${url}`);
    openBrowser(url);
  } else {
    console.error("The local server did not start in time.");
  }

  child.on("exit", (code) => process.exit(code ?? 0));
}

const args = process.argv.slice(2);
const command = args[0] ?? "serve";

if (command === "help" || command === "--help" || command === "-h") {
  printHelp();
} else if (command === "serve" || command === "open") {
  await serve(args.slice(1));
} else if (command === "fresh" || command === "cari" || command === "scan" || command === "hunt") {
  runTs(args);
} else {
  printHelp();
  process.exitCode = 1;
}
