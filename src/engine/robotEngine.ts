import { evaluateWdoOpeningZones } from "./wdoOpeningEngine";
import type { NormalizedCandle } from "../../types";
import type { PersistedManagedRobot } from "../db/tradesDb";
import { registerStrategy, getRegisteredStrategy, type IStrategy } from "./core/IStrategy";
import { checkPreTradeGuards } from "./guards/PreTradeGuard";
import { computeManagedLotVolume, manageActivePosition } from "./trading/TradeManager";

export interface EngineOpenPosition {
  side: "COMPRA" | "VENDA";
  volume: number;
  entryPrice: number;
  currentPrice: number;
  sl: number;
  tp: number;
  floatingPnlBrl: number;
}

export interface EngineOrderDirective {
  type: "OPEN_ORDER" | "CLOSE_MAGIC" | "MODIFY_SL_TP";
  symbol: string;
  magicNumber: number;
  side?: "COMPRA" | "VENDA";
  volume?: number;
  entryPrice?: number;
  sl?: number;
  tp?: number;
  barTime: number;
  reason: string;
}

export interface EngineOverlayLine {
  id: string;
  label: string;
  color: string;
  dashed?: boolean;
  dotted?: boolean;
  lineWidth?: 1 | 2 | 3 | 4;
  values: Array<number | null>;
}

export interface EngineEvaluationResult {
  decision: string;
  directive: EngineOrderDirective | null;
  overlays: EngineOverlayLine[];
}

function calcSmaSeries(closes: number[], period: number): Array<number | null> {
  const p = Math.max(1, Math.trunc(period));
  const out: Array<number | null> = new Array(closes.length).fill(null);
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes.at(i)!;
    if (i >= p) sum -= closes.at(i - p)!;
    if (i >= p - 1) out.splice(i, 1, Number((sum / p).toFixed(4)));
  }
  return out;
}

function calcEmaSeries(closes: number[], period: number): Array<number | null> {
  const p = Math.max(1, Math.trunc(period));
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length < p) return out;
  const k = 2 / (p + 1);
  let seed = 0;
  for (let i = 0; i < p; i++) seed += closes.at(i)!;
  let ema = seed / p;
  out.splice(p - 1, 1, Number(ema.toFixed(4)));
  for (let i = p; i < closes.length; i++) {
    ema = closes.at(i)! * k + ema * (1 - k);
    out.splice(i, 1, Number(ema.toFixed(4)));
  }
  return out;
}

function calcRsiSeries(closes: number[], period: number): Array<number | null> {
  const p = Math.max(2, Math.trunc(period));
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= p) return out;
  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= p; i++) {
    const diff = closes.at(i)! - closes.at(i - 1)!;
    if (diff >= 0) gainSum += diff;
    else lossSum += -diff;
  }
  let avgGain = gainSum / p;
  let avgLoss = lossSum / p;
  out.splice(p, 1, Number((avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)).toFixed(2)));
  for (let i = p + 1; i < closes.length; i++) {
    const diff = closes.at(i)! - closes.at(i - 1)!;
    avgGain = (avgGain * (p - 1) + (diff > 0 ? diff : 0)) / p;
    avgLoss = (avgLoss * (p - 1) + (diff < 0 ? -diff : 0)) / p;
    out.splice(i, 1, Number((avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss)).toFixed(2)));
  }
  return out;
}

function getBrtHHMM(now = new Date()): string {
  return new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false }).format(now);
}

export interface SymbolTickSpec {
  tickSize: number;
  digits: number;
  isTickCountUnit: boolean;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
}

function inferDefaultLotSpec(u: string): { volumeMin: number; volumeMax: number; volumeStep: number } {
  if (/^(IND|DOL)/.test(u)) return { volumeMin: 5, volumeMax: 10000, volumeStep: 5 };
  if (/^(WIN|WDO|BIT|CCM|BGI|ICF)/.test(u)) return { volumeMin: 1, volumeMax: 10000, volumeStep: 1 };
  if (/^[A-Z]{4}(3|4|5|6|11)F$/.test(u)) return { volumeMin: 1, volumeMax: 99, volumeStep: 1 };
  if (/^[A-Z]{4}(3|4|5|6|11)$/.test(u)) return { volumeMin: 100, volumeMax: 1000000, volumeStep: 100 };
  return { volumeMin: 1, volumeMax: 100000, volumeStep: 1 };
}

export function resolveSymbolTickSpec(
  symbol: string,
  refPrice = 0,
  brokerSpec?: { tickSize?: number; digits?: number; volumeMin?: number; volumeMax?: number; volumeStep?: number } | null
): SymbolTickSpec {
  const u = String(symbol || "").trim().toUpperCase();
  const defLot = inferDefaultLotSpec(u);
  const volumeMin = brokerSpec && Number(brokerSpec.volumeMin) > 0 ? Number(brokerSpec.volumeMin) : defLot.volumeMin;
  const volumeMax = brokerSpec && Number(brokerSpec.volumeMax) > 0 ? Number(brokerSpec.volumeMax) : defLot.volumeMax;
  const volumeStep = brokerSpec && Number(brokerSpec.volumeStep) > 0 ? Number(brokerSpec.volumeStep) : defLot.volumeStep;

  if (brokerSpec && Number(brokerSpec.tickSize) > 0) {
    const tickSize = Number(brokerSpec.tickSize);
    const digits = Number.isInteger(brokerSpec.digits) && Number(brokerSpec.digits) >= 0
      ? Number(brokerSpec.digits)
      : tickSize >= 1 ? 0 : tickSize >= 0.1 ? 1 : 2;
    return { tickSize, digits, isTickCountUnit: tickSize < 0.5, volumeMin, volumeMax, volumeStep };
  }
  if (/^(WIN|IND)/.test(u)) return { tickSize: 5, digits: 0, isTickCountUnit: false, volumeMin, volumeMax, volumeStep };
  if (/^(WDO|DOL)/.test(u)) return { tickSize: 0.5, digits: 1, isTickCountUnit: false, volumeMin, volumeMax, volumeStep };
  if (/^BIT/.test(u)) return { tickSize: 20, digits: 0, isTickCountUnit: false, volumeMin, volumeMax, volumeStep };
  if (/^CCM/.test(u)) return { tickSize: 0.01, digits: 2, isTickCountUnit: true, volumeMin, volumeMax, volumeStep };
  if (/^(BGI|ICF)/.test(u)) return { tickSize: 0.05, digits: 2, isTickCountUnit: true, volumeMin, volumeMax, volumeStep };
  if (refPrice > 0 && refPrice < 500) return { tickSize: 0.01, digits: 2, isTickCountUnit: true, volumeMin, volumeMax, volumeStep };
  return { tickSize: 0.01, digits: 2, isTickCountUnit: true, volumeMin, volumeMax, volumeStep };
}

export function snapVolumeToLot(rawVolume: number, spec: Pick<SymbolTickSpec, "volumeMin" | "volumeMax" | "volumeStep">): number {
  const step = spec.volumeStep > 0 ? spec.volumeStep : 1;
  const min = spec.volumeMin > 0 ? spec.volumeMin : step;
  const max = spec.volumeMax >= min ? spec.volumeMax : 1000000;
  const v = Number.isFinite(rawVolume) && rawVolume > 0 ? rawVolume : min;
  const steps = Math.max(1, Math.round((v - min) / step));
  const snapped = Math.min(max, Math.max(min, min + steps * step));
  const decimals = step < 1 ? Math.max(1, String(step).split(".")[1]?.length || 2) : 0;
  return Number(snapped.toFixed(decimals));
}

export function snapPriceToTick(rawPrice: number, tickSize: number, digits: number): number {
  const step = tickSize > 0 ? tickSize : 0.01;
  const snapped = Math.round(rawPrice / step) * step;
  return Number(snapped.toFixed(Math.max(0, digits)));
}

function buildSlTp(
  symbol: string,
  side: "COMPRA" | "VENDA",
  refPrice: number,
  stopPoints: number,
  takePoints: number,
  brokerSpec?: { tickSize?: number; digits?: number } | null
): { sl?: number; tp?: number } {
  const spec = resolveSymbolTickSpec(symbol, refPrice, brokerSpec);
  const rawSlDist = stopPoints > 0 ? (spec.isTickCountUnit ? stopPoints * spec.tickSize : stopPoints) : 0;
  const rawTpDist = takePoints > 0 ? (spec.isTickCountUnit ? takePoints * spec.tickSize : takePoints) : 0;
  const slDist = rawSlDist > 0 ? Math.max(spec.tickSize, Math.round(rawSlDist / spec.tickSize) * spec.tickSize) : 0;
  const tpDist = rawTpDist > 0 ? Math.max(spec.tickSize, Math.round(rawTpDist / spec.tickSize) * spec.tickSize) : 0;

  if (side === "COMPRA") {
    return {
      sl: slDist > 0 ? snapPriceToTick(refPrice - slDist, spec.tickSize, spec.digits) : undefined,
      tp: tpDist > 0 ? snapPriceToTick(refPrice + tpDist, spec.tickSize, spec.digits) : undefined,
    };
  }
  return {
    sl: slDist > 0 ? snapPriceToTick(refPrice + slDist, spec.tickSize, spec.digits) : undefined,
    tp: tpDist > 0 ? snapPriceToTick(refPrice - tpDist, spec.tickSize, spec.digits) : undefined,
  };
}
const emaCrossStrategy: IStrategy = {
  id: "ema_cross",
  name: "Cruzamento de Medias",
  description: "Cruzamento entre media rapida e lenta (EMA/SMA)",
  defaultMaxTradesPerDay: 0,
  evaluate({ robot, candles, closedCandles }) {
    const maType = String(robot.params.maType || "EMA").toUpperCase() === "SMA" ? "SMA" : "EMA";
    const fastP = Math.max(2, Number(robot.params.fastPeriod) || 9);
    const slowP = Math.max(fastP + 1, Number(robot.params.slowPeriod) || 21);
    const closes = candles.map((c) => c.close);
    const fastSeries = maType === "SMA" ? calcSmaSeries(closes, fastP) : calcEmaSeries(closes, fastP);
    const slowSeries = maType === "SMA" ? calcSmaSeries(closes, slowP) : calcEmaSeries(closes, slowP);
    const overlays: EngineOverlayLine[] = [
      { id: `${robot.id}_fast`, label: `${maType} ${fastP}`, color: "#38BDF8", values: fastSeries },
      { id: `${robot.id}_slow`, label: `${maType} ${slowP}`, color: "#F59E0B", values: slowSeries },
    ];
    const fPrev = fastSeries.at(closedCandles.length - 2);
    const sPrev = slowSeries.at(closedCandles.length - 2);
    const fLast = fastSeries.at(closedCandles.length - 1);
    const sLast = slowSeries.at(closedCandles.length - 1);
    if (fPrev != null && sPrev != null && fLast != null && sLast != null) {
      if (fPrev <= sPrev && fLast > sLast) return { direction: "BUY", reason: `Cruzamento alta ${maType}(${fastP}=${fLast.toFixed(1)}) > ${maType}(${slowP}=${sLast.toFixed(1)})`, overlays };
      if (fPrev >= sPrev && fLast < sLast) return { direction: "SELL", reason: `Cruzamento baixa ${maType}(${fastP}=${fLast.toFixed(1)}) < ${maType}(${slowP}=${sLast.toFixed(1)})`, overlays };
      return { direction: "NONE", reason: `Sem cruzamento (${maType}${fastP}=${fLast.toFixed(1)} | ${maType}${slowP}=${sLast.toFixed(1)})`, overlays };
    }
    return { direction: "NONE", reason: `Calculando medias (${closedCandles.length}/${slowP} velas)`, overlays };
  },
};

const rsiReversalStrategy: IStrategy = {
  id: "rsi_reversal",
  name: "Reversao IFR (RSI)",
  description: "Saida de zonas de sobrecompra e sobrevenda do IFR",
  defaultMaxTradesPerDay: 0,
  evaluate({ robot, candles, closedCandles }) {
    const rsiP = Math.max(2, Number(robot.params.rsiPeriod) || 14);
    const oversold = Number(robot.params.oversold) || 30;
    const overbought = Number(robot.params.overbought) || 70;
    const rsiSeries = calcRsiSeries(candles.map((c) => c.close), rsiP);
    const rPrev = rsiSeries.at(closedCandles.length - 2);
    const rLast = rsiSeries.at(closedCandles.length - 1);
    if (rPrev != null && rLast != null) {
      if (rPrev < oversold && rLast >= oversold) return { direction: "BUY", reason: `IFR(${rsiP}) saiu de sobrevenda (${rPrev.toFixed(1)} -> ${rLast.toFixed(1)})`, overlays: [] };
      if (rPrev > overbought && rLast <= overbought) return { direction: "SELL", reason: `IFR(${rsiP}) saiu de sobrecompra (${rPrev.toFixed(1)} -> ${rLast.toFixed(1)})`, overlays: [] };
      return { direction: "NONE", reason: `IFR(${rsiP}) neutro em ${rLast.toFixed(1)} (faixa ${oversold}-${overbought})`, overlays: [] };
    }
    return { direction: "NONE", reason: `Calculando IFR(${rsiP})`, overlays: [] };
  },
};

const breakoutStrategy: IStrategy = {
  id: "breakout",
  name: "Rompimento de Canal",
  description: "Rompimento da maxima/minima das ultimas N velas",
  defaultMaxTradesPerDay: 0,
  evaluate({ robot, candles, closedCandles, lastClosed, prevClosed }) {
    const lookback = Math.max(2, Number(robot.params.lookbackBars) || 10);
    const upperSeries: Array<number | null> = new Array(candles.length).fill(null);
    const lowerSeries: Array<number | null> = new Array(candles.length).fill(null);
    for (let idx = lookback; idx < candles.length; idx++) {
      const sliceWin = candles.slice(idx - lookback, idx);
      upperSeries[idx] = Math.max(...sliceWin.map((b) => b.high));
      lowerSeries[idx] = Math.min(...sliceWin.map((b) => b.low));
    }
    const overlays: EngineOverlayLine[] = [
      { id: `${robot.id}_ch_high`, label: `Canal Sup (${lookback}v)`, color: "#38BDF8", dashed: true, values: upperSeries },
      { id: `${robot.id}_ch_low`, label: `Canal Inf (${lookback}v)`, color: "#F59E0B", dashed: true, values: lowerSeries },
    ];
    if (closedCandles.length > lookback + 1) {
      const win = closedCandles.slice(-(lookback + 1), -1);
      const highest = Math.max(...win.map((b) => b.high));
      const lowest = Math.min(...win.map((b) => b.low));
      if (prevClosed.close <= highest && lastClosed.close > highest) return { direction: "BUY", reason: `Rompimento maxima ${lookback} velas (${lastClosed.close} > ${highest})`, overlays };
      if (prevClosed.close >= lowest && lastClosed.close < lowest) return { direction: "SELL", reason: `Rompimento minima ${lookback} velas (${lastClosed.close} < ${lowest})`, overlays };
      return { direction: "NONE", reason: `Dentro do canal ${lookback}v [${lowest} .. ${highest}]`, overlays };
    }
    return { direction: "NONE", reason: `Formando canal (${closedCandles.length}/${lookback + 1} velas)`, overlays };
  },
};

registerStrategy(emaCrossStrategy);
registerStrategy(rsiReversalStrategy);
registerStrategy(breakoutStrategy);
export function evaluateManagedRobot(input: {
  robot: PersistedManagedRobot;
  candles: NormalizedCandle[];
  resolvedSymbol: string;
  openPosition: EngineOpenPosition | null;
  dailyPnlBrl: number;
  hasPendingCommand: boolean;
  tradesTodayCount?: number;
  consecutiveLosses?: number;
  brokerSpec?: { tickSize?: number; digits?: number; volumeMin?: number; volumeMax?: number; volumeStep?: number } | null;
  now?: Date;
  overrideHHMM?: string;
}): EngineEvaluationResult {
  const { robot, candles, resolvedSymbol, openPosition, dailyPnlBrl, hasPendingCommand } = input;
  const hhmm = input.overrideHHMM || getBrtHHMM(input.now ?? new Date());
  const tradesTodayCount = Math.max(0, Math.trunc(Number(input.tradesTodayCount) || 0));
  const consecutiveLosses = Math.max(0, Math.trunc(Number(input.consecutiveLosses) || 0));

  if (!Array.isArray(candles) || candles.length < 5) {
    return { decision: `Aguardando historico de candles (${candles?.length ?? 0} velas)`, directive: null, overlays: [] };
  }

  const closed = candles.slice(0, -1);
  const lastClosed = closed.at(-1)!;
  const prevClosed = closed.at(-2)!;
  const formingCandle = candles.at(-1)!;
  const lastBarTime = Number(lastClosed.time || lastClosed.index || 0);
  const refPrice = formingCandle.close || lastClosed.close;
  const spec = resolveSymbolTickSpec(resolvedSymbol, refPrice, input.brokerSpec);

  if (openPosition) {
    const posAction = manageActivePosition({
      robot,
      symbol: resolvedSymbol,
      openPosition,
      dailyPnlBrl,
      hhmm,
      barTime: lastBarTime,
      spec,
      hasPendingCommand,
      buildInitialSlTp: (side, entry) => buildSlTp(resolvedSymbol, side, entry, robot.risk.stopPoints, robot.risk.takePoints, input.brokerSpec),
    });
    if (posAction) return { decision: posAction.decision, directive: posAction.directive, overlays: [] };
  }

  if (robot.strategyType === "wdo_opening_zones") {
    const zRes = evaluateWdoOpeningZones({ ...input, hhmm });
    if (zRes.directive?.type === "OPEN_ORDER" && zRes.directive.side) {
      const guard = checkPreTradeGuards({ robot, symbol: resolvedSymbol, hhmm, lastBarTime: zRes.directive.barTime, dailyPnlBrl, tradesTodayCount, defaultMaxTradesPerDay: 1, hasPendingCommand });
      if (!guard.allowed) return { decision: guard.reason, directive: null, overlays: zRes.overlays };
      zRes.directive.volume = computeManagedLotVolume(robot, spec, consecutiveLosses);
    }
    return zRes;
  }

  const strategy = getRegisteredStrategy(robot.strategyType);
  if (!strategy) return { decision: `Estrategia nao registrada: ${robot.strategyType}`, directive: null, overlays: [] };

  const sig = strategy.evaluate({ robot, candles, closedCandles: closed, lastClosed, prevClosed, formingCandle, spec, hhmm });
  if (sig.direction === "NONE") return { decision: sig.reason, directive: null, overlays: sig.overlays };

  const desiredSide: "COMPRA" | "VENDA" = sig.direction === "BUY" ? "COMPRA" : "VENDA";

  if (openPosition) {
    if (openPosition.side === desiredSide) return { decision: `Posicionado em ${openPosition.side} | ${sig.reason}`, directive: null, overlays: sig.overlays };
    if (!robot.risk.reverseOnOpposite) return { decision: `Sinal ${desiredSide} ignorado (reversao desativada)`, directive: null, overlays: sig.overlays };
    if (hasPendingCommand) return { decision: `Reversao para ${desiredSide} aguardando comando pendente`, directive: null, overlays: sig.overlays };
    return {
      decision: `Reversao para ${desiredSide}: ${sig.reason}`,
      directive: { type: "CLOSE_MAGIC", symbol: resolvedSymbol, magicNumber: robot.magicNumber, barTime: lastBarTime, reason: `Reversao: ${sig.reason}` },
      overlays: sig.overlays,
    };
  }

  const guard = checkPreTradeGuards({ robot, symbol: resolvedSymbol, hhmm, lastBarTime, dailyPnlBrl, tradesTodayCount, defaultMaxTradesPerDay: strategy.defaultMaxTradesPerDay, hasPendingCommand });
  if (!guard.allowed) return { decision: `${guard.reason} (${sig.reason})`, directive: null, overlays: sig.overlays };

  const entry = sig.entryPrice ?? refPrice;
  const { sl, tp } = buildSlTp(resolvedSymbol, desiredSide, entry, robot.risk.stopPoints, robot.risk.takePoints, input.brokerSpec);
  const safeVolume = computeManagedLotVolume(robot, spec, consecutiveLosses);

  return {
    decision: `Entrada ${desiredSide} (${safeVolume}x): ${sig.reason}`,
    directive: { type: "OPEN_ORDER", symbol: resolvedSymbol, magicNumber: robot.magicNumber, side: desiredSide, volume: safeVolume, entryPrice: entry, sl, tp, barTime: lastBarTime, reason: sig.reason },
    overlays: sig.overlays,
  };
}