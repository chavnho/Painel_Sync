import rawPainelSyncMq5 from '../../Painel_Sync.mq5?raw';
import type {
  LiveCandle,
  Mt5SyncCredentials,
} from '../types/trading';

const STORAGE_KEY = 'painel_sync_mt5_credentials_v2';
const TAB_CLIENT_KEY = 'painel_sync_tab_client_id_v1';

export function getTabClientId(): string {
  try {
    let id = sessionStorage.getItem(TAB_CLIENT_KEY);
    if (!id) {
      id = randomId('tab_', 10);
      sessionStorage.setItem(TAB_CLIENT_KEY, id);
    }
    return id;
  } catch {
    return 'tab_default';
  }
}

export const API_BASE_URL = String(
  import.meta.env.VITE_API_URL ?? 'http://localhost:3000'
).replace(/\/$/, '');

function randomId(prefix: string, length: number): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = prefix;
  for (let i = 0; i < length; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function loadOrCreateMt5SyncCredentials(): Mt5SyncCredentials {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Mt5SyncCredentials>;
      if (parsed.channelId && parsed.token) {
        return { channelId: parsed.channelId, token: parsed.token };
      }
    }
  } catch {
    // ignora storage inválido
  }
  return regenerateMt5SyncCredentials();
}

export function regenerateMt5SyncCredentials(): Mt5SyncCredentials {
  const creds: Mt5SyncCredentials = {
    channelId: randomId('ps_', 10),
    token: randomId('tk_', 18),
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(creds));
  } catch {
    // ignora erro de storage
  }
  return creds;
}

export async function fetchCandles(channelId: string, token: string, symbol: string, timeframe: string, signal?: AbortSignal, date?: string, tail?: number): Promise<LiveCandle[]> {
  const dateParam = date ? `&date=${encodeURIComponent(date)}` : "";
  const url = `${API_BASE_URL}/api/mt5-sync/${channelId}/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}${dateParam}${tail && tail > 0 ? `&tail=${Math.floor(tail)}` : ""}`;
  //console.log(`Fetching candles from: ${url}`);

  const response = await fetch(url, {
    headers: {
      "Content-Type": "application/json",
      "x-sync-token": token,
      "X-Client-Id": getTabClientId(),
    },
    signal,
  });

  if (!response.ok) {
    const errorBody = await response.text();
    console.error(`Failed to fetch candles for ${symbol}. Status: ${response.status} ${response.statusText}`);
    console.error(`Response body: ${errorBody}`);
    throw new Error(`Failed to fetch candles for ${symbol}: ${response.statusText}`);
  }

  try {
    const data = await response.json();
    return Array.isArray(data.candles) ? data.candles : [];
  } catch (e) {
    console.error("Failed to parse JSON response from candles endpoint.");
    throw new Error("Invalid JSON response from server");
  }
}

export async function fetchSymbols(
  channelId: string,
  token: string,
  signal?: AbortSignal
): Promise<string[]> {
  const url = `${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/symbols`;
  const response = await fetch(url, {
    headers: { "x-sync-token": token },
    signal,
  });
  if (!response.ok) return [];
  try {
    const data = await response.json();
    return Array.isArray(data.symbols)
      ? data.symbols.map((s: unknown) => String(s)).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function tryFetchCandles(
  channelId: string,
  token: string,
  symbol: string,
  timeframe: string,
  signal?: AbortSignal,
  date?: string,
  tail?: number
): Promise<LiveCandle[] | null> {
  try {
    const dateParam = date ? `&date=${encodeURIComponent(date)}` : '';
    const url = `${API_BASE_URL}/api/mt5-sync/${channelId}/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${encodeURIComponent(timeframe)}${dateParam}${tail && tail > 0 ? `&tail=${Math.floor(tail)}` : ""}`;
    const response = await fetch(url, {
      headers: { 'X-Client-Id': getTabClientId(), "x-sync-token": token },
      signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data.candles) ? data.candles : [];
  } catch {
    return null;
  }
}

export async function requestCandlesFromMt5(
  channelId: string,
  token: string,
  symbol: string,
  timeframe: string,
  isManualRequest?: boolean,
  signal?: AbortSignal,
  date?: string
): Promise<void> {
  const url = `${API_BASE_URL}/api/mt5-sync/${channelId}/request`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-sync-token": token,
    },
    body: JSON.stringify({ symbol, timeframe, isManualRequest, ...(date ? { date } : {}) }),
    signal,
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Falha ao solicitar candles (${response.status}): ${body}`);
  }
}

export async function syncCandlesWithMt5(
  channelId: string,
  token: string,
  symbol: string,
  timeframe: string,
  options: { timeoutMs?: number; intervalMs?: number; force?: boolean; signal?: AbortSignal; isManualRequest?: boolean; date?: string } = {}
): Promise<Array<LiveCandle>> {
  const isRangeRequest = typeof options.date === 'string' && options.date.startsWith('from:');
  const { timeoutMs = isRangeRequest ? 30000 : 15000, intervalMs = 1000, force = false, signal, isManualRequest, date } = options;

  if (signal?.aborted) return new Array<LiveCandle>();

  const getSig = (arr: Array<LiveCandle> | null) => {
    if (!arr || arr.length === 0) return '';
    const first = arr[0];
    const last = arr[arr.length - 1];
    return `${first?.time}:${last?.time}:${arr.length}:${last?.open}:${last?.high}:${last?.low}:${last?.close}:${last?.volume}`;
  };

  const initialCached = await tryFetchCandles(channelId, token, symbol, timeframe, signal, date);
  if (!force && initialCached && initialCached.length > 0) {
    return initialCached;
  }
  const prevSig = force ? getSig(initialCached) : '';

  await requestCandlesFromMt5(channelId, token, symbol, timeframe, isManualRequest, signal, date);

  const deadline = Date.now() + timeoutMs;
  let latestCandles: Array<LiveCandle> = initialCached || new Array<LiveCandle>();
  while (Date.now() < deadline) {
    if (signal?.aborted) return new Array<LiveCandle>();
    await delay(intervalMs);
    if (signal?.aborted) return new Array<LiveCandle>();
    const candles = await tryFetchCandles(channelId, token, symbol, timeframe, signal, date);
    if (candles && candles.length > 0) {
      latestCandles = candles;
      if (!force || getSig(candles) !== prevSig) {
        return candles;
      }
    }
  }

  return latestCandles;
}

export function aggregateCandles(candles: LiveCandle[], factor: number, baseTfSeconds = 60): LiveCandle[] {
  if (factor <= 1) return candles;
  const safeFactor = Math.max(1, Math.trunc(factor));
  const bucketSec = Math.max(60, Math.trunc(baseTfSeconds) * safeFactor);
  const buckets = new Map<number, LiveCandle>();
  for (const c of candles) {
    const t = Number(c.time);
    if (!Number.isFinite(t) || t <= 0) continue;
    const bucket = Math.floor(t / bucketSec) * bucketSec;
    const cur = buckets.get(bucket);
    if (!cur) {
      buckets.set(bucket, {
        ...c,
        index: 0,
        time: bucket,
        volume: Number(c.volume) || 0,
      });
    } else {
      cur.high = Math.max(cur.high, c.high);
      cur.low = Math.min(cur.low, c.low);
      cur.close = c.close;
      cur.volume = (Number(cur.volume) || 0) + (Number(c.volume) || 0);
    }
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => a - b)
    .map(([, c], idx) => ({ ...c, index: idx }));
}

export function buildPainelSyncMql5({ endpointUrl, token, channelId = '', mode = 'service' }: { endpointUrl: string; token: string; channelId?: string; mode?: 'ea' | 'service'; magicNumber?: number; robotName?: string }): string {
  const esc = (v: string) => v.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  let out = rawPainelSyncMq5
    .replace(/(input\s+string\s+InpEndpointUrl\s*=\s*)"[^"]*"/, `$1"${esc(endpointUrl)}"`)
    .replace(/(input\s+string\s+InpChannelId\s*=\s*)"[^"]*"/, `$1"${esc(channelId)}"`)
    .replace(/(input\s+string\s+InpToken\s*=\s*)"[^"]*"/, `$1"${esc(token)}"`);

  if (mode === 'ea') {
    out = out
      .replace(/^#property\s+service\s*\r?\n/m, '')
      .replace(/void\s+OnStart\s*\(\s*\)/, 'int OnInit()\r\n{\r\n   EventSetMillisecondTimer(200);\r\n   return(INIT_SUCCEEDED);\r\n}\r\nvoid OnDeinit(const int reason)\r\n{\r\n   EventKillTimer();\r\n   CleanupTempSymbols("", 0);\r\n}\r\nvoid OnTimer()');
  }

  return out;
}

export async function sendRemoteCommand(
  channelId: string,
  token: string,
  payload: {
    action: "CLOSE_MAGIC" | "CANCEL_ORDERS" | "CLOSE_ALL" | "OPEN_ORDER" | "MODIFY_SL_TP";
    magicNumber?: number;
    symbol?: string;
    side?: "COMPRA" | "VENDA";
    volume?: number;
    price?: number;
    sl?: number;
    tp?: number;
    ttlSeconds?: number;
  }
) {
  const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/commands`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-sync-token": token,
    },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || "Falha ao enviar comando ao MT5");
  }
  return data.command;
}

export async function fetchRecentCommands(channelId: string, token: string) {
  const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/commands`, {
    headers: { "x-sync-token": token },
  });
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.commands) ? data.commands : [];
}

export async function fetchManagedRobots(channelId: string, token: string) {
  const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/managed-robots`, {
    headers: { "x-sync-token": token },
  });
  if (!res.ok) return new Array();
  const data = await res.json();
  return Array.isArray(data?.robots) ? data.robots : new Array();
}

export async function createManagedRobotApi(channelId: string, token: string, payload: Record<string, unknown>) {
  const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/managed-robots`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-sync-token": token },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Falha ao criar robo");
  return data.robot;
}

export async function updateManagedRobotApi(channelId: string, token: string, robotId: string, patch: Record<string, unknown>) {
  const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/managed-robots/${encodeURIComponent(robotId)}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", "x-sync-token": token },
    body: JSON.stringify(patch),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data?.error || "Falha ao atualizar robo");
  return data.robot;
}

export async function deleteManagedRobotApi(channelId: string, token: string, robotId: string) {
  const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/managed-robots/${encodeURIComponent(robotId)}`, {
    method: "DELETE",
    headers: { "x-sync-token": token },
  });
  if (!res.ok) throw new Error("Falha ao remover robo");
}

export interface SymbolTickSpecInfo {
  symbol: string;
  resolvedSymbol: string;
  tickSize: number;
  digits: number;
  isTickCountUnit: boolean;
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
  source: 'mt5' | 'b3_default';
}

export async function fetchSymbolTickSpec(channelId: string, token: string, symbol: string): Promise<SymbolTickSpecInfo | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/symbol-spec?symbol=${encodeURIComponent(symbol)}`, {
      headers: { "x-sync-token": token },
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.ok ? data : null;
  } catch {
    return null;
  }
}

export async function fetchReplayTicks(
  channelId: string,
  token: string,
  symbol: string,
  date: string,
  force = false,
  fromHour = "",
  toHour = ""
): Promise<{ ticks: Array<[number, number, number]>; source: string }> {
  try {
    const hPart = fromHour ? `&fromHour=${encodeURIComponent(fromHour)}&toHour=${encodeURIComponent(toHour || fromHour)}` : "";
    const q = `symbol=${encodeURIComponent(symbol)}&date=${encodeURIComponent(date)}${hPart}${force ? "&force=true" : ""}`;
    const res = await fetch(`${API_BASE_URL}/api/mt5-sync/${encodeURIComponent(channelId)}/ticks?${q}`, {
      headers: { "x-sync-token": token },
    });
    if (!res.ok) return { ticks: new Array<[number, number, number]>(), source: "error" };
    const data = await res.json();
    return {
      ticks: Array.isArray(data?.ticks) ? data.ticks : new Array<[number, number, number]>(),
      source: String(data?.source || "empty"),
    };
  } catch {
    return { ticks: new Array<[number, number, number]>(), source: "error" };
  }
}
