import fs from "node:fs";
import path from "node:path";

const srcDir = path.resolve("mt5/src");
const outFile = path.resolve("Painel_Sync.mq5");
const included = new Set();

function bundleFile(filePath) {
  const abs = path.resolve(filePath);
  if (included.has(abs)) return "";
  included.add(abs);

  const raw = fs.readFileSync(abs, "utf8");
  const outLines = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed === "#pragma once") continue;
    const incMatch = trimmed.match(/^#include\s+"([^"]+)"$/);
    if (incMatch) {
      const target = path.resolve(path.dirname(abs), incMatch[1]);
      if (fs.existsSync(target)) {
        outLines.push(`// >>> BEGIN ${incMatch[1]}`);
        outLines.push(bundleFile(target));
        outLines.push(`// <<< END ${incMatch[1]}`);
        continue;
      }
    }
    outLines.push(line);
  }
  return outLines.join("\r\n");
}

const bundled = bundleFile(path.join(srcDir, "Painel_Sync.mq5"));
fs.writeFileSync(outFile, bundled + "\r\n", "utf8");
console.log(`[build-mq5] Gerado ${outFile} (${bundled.split(/\r?\n/).length} linhas)`);
