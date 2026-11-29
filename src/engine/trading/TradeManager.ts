import type { PersistedManagedRobot } from "../../db/tradesDb";
import type { EngineOpenPosition, EngineOrderDirective, SymbolTickSpec } from "../robotEngine";
import { snapPriceToTick, snapVolumeToLot } from "../robotEngine";

export function computeManagedLotVolume(robot: PersistedManagedRobot, spec: SymbolTickSpec, consecutiveLosses = 0): number {
  const baseVol = Math.max(spec.volumeMin, Number(robot.risk.volume) || 1);
  const doubleAfter = Math.max(0, Math.trunc(Number(robot.params?.doubleAfterLosses) || 0));
  const accumulate = Boolean(robot.params?.doubleAccumulate);
  let mult = 1;
  if (doubleAfter > 0 && consecutiveLosses >= doubleAfter) {
    mult = accumulate ? Math.pow(2, Math.min(4, Math.floor(consecutiveLosses / doubleAfter))) : 2;
  }
  return snapVolumeToLot(baseVol * mult, spec);
}

export function manageActivePosition(input: {
  robot: PersistedManagedRobot;
  symbol: string;
  openPosition: EngineOpenPosition;
  dailyPnlBrl: number;
  hhmm: string;
  barTime: number;
  spec: SymbolTickSpec;
  hasPendingCommand: boolean;
  buildInitialSlTp: (side: "COMPRA" | "VENDA", refPrice: number) => { sl?: number; tp?: number };
}): { decision: string; directive: EngineOrderDirective } | null {
  const { robot, symbol, openPosition, dailyPnlBrl, hhmm, barTime, spec, hasPendingCommand, buildInitialSlTp } = input;
  if (hasPendingCommand) return null;

  if (robot.risk.closeTime && hhmm >= robot.risk.closeTime) {
    return {
      decision: `Encerramento horario (${hhmm} >= ${robot.risk.closeTime}) -> zerando posicao`,
      directive: { type: "CLOSE_MAGIC", symbol, magicNumber: robot.magicNumber, barTime, reason: `Zeragem fim de dia ${robot.risk.closeTime}` },
    };
  }

  const maxLoss = Math.max(0, Number(robot.risk.maxDailyLossBrl) || 0);
  if (maxLoss > 0 && (dailyPnlBrl + openPosition.floatingPnlBrl) <= -maxLoss) {
    return {
      decision: `Stop diario em aberto atingido -> zerando`,
      directive: { type: "CLOSE_MAGIC", symbol, magicNumber: robot.magicNumber, barTime, reason: `Stop diario em aberto (-R$ ${maxLoss.toFixed(2)})` },
    };
  }

  const expected = buildInitialSlTp(openPosition.side, openPosition.entryPrice);
  const missingSl = (expected.sl ?? 0) > 0 && openPosition.sl <= 0;
  const missingTp = (expected.tp ?? 0) > 0 && openPosition.tp <= 0;
  if (missingSl || missingTp) {
    return {
      decision: `Protegendo posicao orfa (restaurando SL/TP no MT5)`,
      directive: { type: "MODIFY_SL_TP", symbol, magicNumber: robot.magicNumber, side: openPosition.side, sl: openPosition.sl > 0 ? openPosition.sl : expected.sl, tp: openPosition.tp > 0 ? openPosition.tp : expected.tp, barTime, reason: "Protecao automatica de posicao orfa" },
    };
  }

  const beTriggerPts = Math.max(0, Number(robot.params?.breakEvenTrigger) || 0);
  const beOffsetPts = Math.max(0, Number(robot.params?.breakEvenOffset) || 0);
  const trailDistPts = Math.max(0, Number(robot.params?.trailingDistance) || 0);

  if (beTriggerPts > 0 || trailDistPts > 0) {
    const unitMult = spec.isTickCountUnit ? spec.tickSize : 1;
    const profitDist = openPosition.side === "COMPRA" ? openPosition.currentPrice - openPosition.entryPrice : openPosition.entryPrice - openPosition.currentPrice;
    let desiredSl = openPosition.sl;

    if (beTriggerPts > 0 && profitDist >= beTriggerPts * unitMult) {
      const bePrice = openPosition.side === "COMPRA"
        ? snapPriceToTick(openPosition.entryPrice + beOffsetPts * unitMult, spec.tickSize, spec.digits)
        : snapPriceToTick(openPosition.entryPrice - beOffsetPts * unitMult, spec.tickSize, spec.digits);
      if (openPosition.side === "COMPRA" && (desiredSl <= 0 || bePrice > desiredSl + spec.tickSize * 0.5)) desiredSl = bePrice;
      else if (openPosition.side === "VENDA" && (desiredSl <= 0 || bePrice < desiredSl - spec.tickSize * 0.5)) desiredSl = bePrice;
    }

    if (trailDistPts > 0 && profitDist >= trailDistPts * unitMult) {
      const trailPrice = openPosition.side === "COMPRA"
        ? snapPriceToTick(openPosition.currentPrice - trailDistPts * unitMult, spec.tickSize, spec.digits)
        : snapPriceToTick(openPosition.currentPrice + trailDistPts * unitMult, spec.tickSize, spec.digits);
      if (openPosition.side === "COMPRA" && (desiredSl <= 0 || trailPrice > desiredSl + spec.tickSize * 0.5)) desiredSl = trailPrice;
      else if (openPosition.side === "VENDA" && (desiredSl <= 0 || trailPrice < desiredSl - spec.tickSize * 0.5)) desiredSl = trailPrice;
    }

    if (desiredSl > 0 && Math.abs(desiredSl - openPosition.sl) >= spec.tickSize * 0.5) {
      return {
        decision: `Ajustando Stop Loss para ${desiredSl.toFixed(spec.digits)} (BE/Trailing)`,
        directive: { type: "MODIFY_SL_TP", symbol, magicNumber: robot.magicNumber, side: openPosition.side, sl: desiredSl, tp: openPosition.tp > 0 ? openPosition.tp : undefined, barTime, reason: `Break-Even / Trailing Stop -> ${desiredSl.toFixed(spec.digits)}` },
      };
    }
  }
  return null;
}