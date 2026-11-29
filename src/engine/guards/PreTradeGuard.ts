import type { PersistedManagedRobot } from "../../db/tradesDb";

export interface PreTradeCheckInput {
  robot: PersistedManagedRobot;
  symbol: string;
  hhmm: string;
  lastBarTime: number;
  dailyPnlBrl: number;
  tradesTodayCount: number;
  defaultMaxTradesPerDay: number;
  hasPendingCommand: boolean;
}

export interface PreTradeCheckResult { allowed: boolean; reason: string; }

const B3_FUTURES_RE = /^(WIN|WDO|IND|DOL|BIT|CCM|BGI|ICF)/i;

export function checkPreTradeGuards(input: PreTradeCheckInput): PreTradeCheckResult {
  const { robot, symbol, hhmm, lastBarTime, dailyPnlBrl, tradesTodayCount, defaultMaxTradesPerDay, hasPendingCommand } = input;
  if (B3_FUTURES_RE.test(symbol.trim()) && hhmm < "09:00") return { allowed: false, reason: `Pre-abertura / leilao B3 (${hhmm} < 09:00)` };
  const startTime = robot.risk.startTime || "09:05";
  const endTime = robot.risk.endTime || "17:15";
  if (hhmm < startTime) return { allowed: false, reason: `Aguardando inicio da janela (${hhmm} < ${startTime})` };
  if (hhmm > endTime) return { allowed: false, reason: `Fora da janela de entrada (${hhmm} > ${endTime})` };
  const maxTrades = Number(robot.params?.maxTradesPerDay) > 0 ? Math.trunc(Number(robot.params.maxTradesPerDay)) : defaultMaxTradesPerDay;
  if (maxTrades > 0 && tradesTodayCount >= maxTrades) return { allowed: false, reason: `Limite diario de operacoes atingido (${tradesTodayCount}/${maxTrades})` };
  const maxLoss = Math.max(0, Number(robot.risk.maxDailyLossBrl) || 0);
  if (maxLoss > 0 && dailyPnlBrl <= -maxLoss) return { allowed: false, reason: `Stop diario atingido (${dailyPnlBrl.toFixed(2)} <= -${maxLoss.toFixed(2)})` };
  const maxGain = Math.max(0, Number(robot.params?.maxDailyGainBrl) || 0);
  if (maxGain > 0 && dailyPnlBrl >= maxGain) return { allowed: false, reason: `Meta diaria atingida (${dailyPnlBrl.toFixed(2)} >= +${maxGain.toFixed(2)})` };
  if (hasPendingCommand) return { allowed: false, reason: "Ordem pendente aguardando confirmacao no MT5" };
  if (lastBarTime > 0 && robot.lastSignalBar === lastBarTime) return { allowed: false, reason: `Sinal ja processado nesta barra (${lastBarTime})` };
  return { allowed: true, reason: "OK" };
}