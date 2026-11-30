export interface NormalizedCandle {
  index: number;
  time?: number;
  timeLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

interface AccountSnapshot {
  login?: string;
  server?: string;
  broker?: string;
  mode: "DEMO" | "REAL";
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  dailyPnlBrl: number;
}

export interface PendingRequest {
  id: string;
  channelId: string;
  symbol: string;
  timeframe: string;
  date?: string;
  timestamp: number;
  status: "pending" | "processing" | "completed" | "failed";
  result?: NormalizedCandle[];
  error?: string;
  isManualRequest?: boolean;
  bars?: number;
}

export interface PairingAttemptEvent {
  id: string;
  timestamp: string;
  outcome: "success" | "error" | "request" | "info";
  httpStatus: number;
  source: string;
  summary: string;
  detail: string;
  requestId?: string;
  symbol?: string;
  timeframe?: string;
  candlesCount?: number;
  tradesCount?: number;
  magicNumber?: number;
  category?: "orders" | "positions" | "connection" | "server";
}

export interface LiveSyncChannel {
  eaExecutorAlive?: boolean;
  token: string;
  updatedAtMs: number;
  lastEaHeartbeatMs?: number;
  eaStopped?: boolean;
  account: any;
  robots: Map<string, any>;
  symbols: string[];
  activeContracts?: Record<string, string>;
  symbolSpecs?: Record<string, { tickSize: number; digits: number; volumeMin?: number; volumeMax?: number; volumeStep?: number }>;
  pairingEvents: PairingAttemptEvent[];
  subscribers: Set<any>;
}

