import type { NormalizedCandle } from "../../../types";
import type { PersistedManagedRobot } from "../../db/tradesDb";
import type { EngineOverlayLine, SymbolTickSpec } from "../robotEngine";

export type StrategyDirection = "BUY" | "SELL" | "NONE";

export interface StrategyContext {
  robot: PersistedManagedRobot;
  candles: NormalizedCandle[];
  closedCandles: NormalizedCandle[];
  lastClosed: NormalizedCandle;
  prevClosed: NormalizedCandle;
  formingCandle: NormalizedCandle;
  spec: SymbolTickSpec;
  hhmm: string;
}

export interface StrategySignalOutput {
  direction: StrategyDirection;
  entryPrice?: number;
  reason: string;
  overlays: EngineOverlayLine[];
}

export interface IStrategy {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly defaultMaxTradesPerDay: number;
  evaluate(ctx: StrategyContext): StrategySignalOutput;
}

const strategyRegistry = new Map<string, IStrategy>();
export function registerStrategy(strategy: IStrategy): void { strategyRegistry.set(strategy.id, strategy); }
export function getRegisteredStrategy(id: string): IStrategy | undefined { return strategyRegistry.get(id); }
export function listRegisteredStrategies(): IStrategy[] { return Array.from(strategyRegistry.values()); }