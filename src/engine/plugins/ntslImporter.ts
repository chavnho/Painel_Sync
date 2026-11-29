import type { PersistedManagedRobot } from "../../db/tradesDb";

export interface NtslImportResult {
  ok: boolean;
  strategyType: PersistedManagedRobot["strategyType"];
  params: Record<string, unknown>;
  riskPatch: Partial<PersistedManagedRobot["risk"]>;
  warnings: string[];
}

export function importNtslStrategyPlugin(sourceCode: string): NtslImportResult {
  const code = String(sourceCode || "");
  const warnings: string[] = [];
  const params: Record<string, unknown> = {};
  const riskPatch: Partial<PersistedManagedRobot["risk"]> = {};
  if (!code.trim()) return { ok: false, strategyType: "ema_cross", params, riskPatch, warnings: ["Codigo NTSL vazio."] };

  let strategyType: PersistedManagedRobot["strategyType"] = "ema_cross";
  if (/\b(RSI|IFR)\s*\(/i.test(code)) {
    strategyType = "rsi_reversal";
    const mPeriod = code.match(/\b(?:RSI|IFR)\s*\(\s*(\d+)/i);
    if (mPeriod) params.rsiPeriod = Math.max(2, Number(mPeriod[1]));
    const mOs = code.match(/<\s*(\d{1,2})\b/);
    const mOb = code.match(/>\s*(\d{2})\b/);
    if (mOs) params.oversold = Number(mOs[1]);
    if (mOb) params.overbought = Number(mOb[1]);
  } else if (/\b(Highest|Lowest|Maxima|Minima)\s*\(/i.test(code)) {
    strategyType = "breakout";
    const mLook = code.match(/\b(?:Highest|Lowest)\s*\([^,]+,\s*(\d+)/i);
    if (mLook) params.lookbackBars = Math.max(2, Number(mLook[1]));
  } else {
    strategyType = "ema_cross";
    params.maType = /\bMediaExp\s*\(/i.test(code) ? "EMA" : "SMA";
    const periods = Array.from(code.matchAll(/\bMedia(?:Exp)?\s*\(\s*(\d+)/gi)).map((m) => Number(m[1])).filter((n) => Number.isFinite(n) && n >= 2).sort((a, b) => a - b);
    if (periods.length >= 2) { params.fastPeriod = periods[0]; params.slowPeriod = periods[periods.length - 1]; }
    else if (periods.length === 1) { params.fastPeriod = periods[0]; params.slowPeriod = periods[0] * 2; warnings.push("Apenas uma media encontrada; periodo lento estimado em 2x."); }
    else { warnings.push("Nenhum indicador reconhecido explicitamente; usando template Cruzamento de Medias."); }
  }
  const mStop = code.match(/\b(?:StopLoss|Stop)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
  const mGain = code.match(/\b(?:TakeProfit|Gain|Alvo)\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
  if (mStop) riskPatch.stopPoints = Math.max(1, Number(mStop[1]));
  if (mGain) riskPatch.takePoints = Math.max(1, Number(mGain[1]));
  return { ok: true, strategyType, params, riskPatch, warnings };
}