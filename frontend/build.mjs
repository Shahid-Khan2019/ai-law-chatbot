import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const sourceDir = fileURLToPath(new URL(".", import.meta.url));
const outputDir = join(sourceDir, "dist");
const apiUrl = (process.env.BACKEND_API_URL || "").replace(/\/$/, "");

if (!apiUrl.startsWith("https://")) {
  throw new Error("Set BACKEND_API_URL to the deployed HTTPS Render service URL.");
}

rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

for (const name of readdirSync(sourceDir)) {
  if (name === "dist" || name === "build.mjs") continue;
  cpSync(join(sourceDir, name), join(outputDir, name), { recursive: true });
}

writeFileSync(
  join(outputDir, "config.js"),
  `window.API_URL = ${JSON.stringify(apiUrl)};\n`,
  "utf8",
);
console.log(`Built Cloudflare Pages site with API endpoint ${apiUrl}`);
