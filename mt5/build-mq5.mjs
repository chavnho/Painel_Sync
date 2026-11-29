import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_SRC_DIR = path.resolve(__dirname, "src");

function bundleFile(filePath, included) {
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
        outLines.push(bundleFile(target, included));
        outLines.push(`// <<< END ${incMatch[1]}`);
        continue;
      }
    }
    outLines.push(line);
  }
  return outLines.join("\r\n");
}

export function assemblePainelSyncMq5({ endpointUrl = "http://127.0.0.1:3000", token = "", channelId = "", mode = "service", srcDir = DEFAULT_SRC_DIR } = {}) {
  const esc = (v) => String(v ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const included = new Set();
  let out = bundleFile(path.join(srcDir, "Painel_Sync.mq5"), included);

  out = out
    .replace(/(input\s+string\s+InpEndpointUrl\s*=\s*)"[^"]*"/, `$1"${esc(endpointUrl)}"`)
    .replace(/(input\s+string\s+InpChannelId\s*=\s*)"[^"]*"/, `$1"${esc(channelId)}"`)
    .replace(/(input\s+string\s+InpToken\s*=\s*)"[^"]*"/, `$1"${esc(token)}"`);

  if (mode === "ea") {
    out = out
      .replace(/^#property\s+service\s*\r?\n/m, "")
      .replace(/void\s+OnStart\s*\(\s*\)/, 'int OnInit()\r\n{\r\n   EventSetMillisecondTimer(200);\r\n   return(INIT_SUCCEEDED);\r\n}\r\nvoid OnDeinit(const int reason)\r\n{\r\n   EventKillTimer();\r\n   CleanupTempSymbols("", 0);\r\n}\r\nvoid OnTimer()');
  }

  return out + "\r\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const outFile = path.resolve("Painel_Sync.mq5");
  const bundled = assemblePainelSyncMq5();
  fs.writeFileSync(outFile, bundled, "utf8");
  console.log(`[build-mq5] Gerado ${outFile} (${bundled.split(/\r?\n/).length} linhas)`);
}
