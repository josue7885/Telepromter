"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "mobile", "www");
const assets = [
  ["mobile/companion.html", "index.html"],
  ["mobile/companion.js", "companion.js"],
  ["mobile/offline.js", "offline.js"],
  ["livevoz-logo.png", "livevoz-logo.png"]
];

fs.mkdirSync(output, { recursive: true });
for (const [asset, destinationName] of assets) {
  const source = path.join(root, asset);
  if (!fs.existsSync(source)) throw new Error(`Falta el recurso Android requerido: ${asset}`);
  fs.copyFileSync(source, path.join(output, destinationName));
}

const esbuild = require(require.resolve("esbuild", { paths: [path.join(root, "mobile")] }));
const qrcode = require.resolve("qrcode/lib/browser.js", { paths: [path.join(root, "mobile")] });
esbuild.buildSync({
  entryPoints: [qrcode],
  bundle: true,
  platform: "browser",
  format: "iife",
  globalName: "QRCode",
  target: "es2020",
  outfile: path.join(output, "qrcode.js")
});
esbuild.buildSync({
  entryPoints: [path.join(root, "mobile", "host-bridge.js")],
  bundle: true,
  platform: "browser",
  format: "iife",
  target: "es2020",
  outfile: path.join(output, "host-bridge.js")
});

console.log(`LiveVoz V15 Android preparado en ${path.relative(root, output)}`);
