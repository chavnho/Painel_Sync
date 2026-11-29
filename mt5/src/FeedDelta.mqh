#pragma once
#include "Config.mqh"
#include "HttpClient.mqh"
#include "OrderGuard.mqh"

void SendFastFocusDelta(const string symbol, const string tfStr)
{
   if(IsStopped() || symbol == "" || tfStr == "") return;
   uint nowMs = GetTickCount();
   if(g_fastBackoffUntilMs > 0 && (int)(g_fastBackoffUntilMs - nowMs) > 0) return;

   ENUM_TIMEFRAMES period = StringToTimeframe(tfStr);
   MqlRates rates[];
   ArraySetAsSeries(rates, false);
   int copied = CopyRates(symbol, period, 0, 3, rates);
   if(copied <= 0 || ArraySize(rates) < copied) return;

   int digits = (int)MathMax(0, MathMin(8, SymbolInfoInteger(symbol, SYMBOL_DIGITS)));
   MqlRates lastBar = rates[copied - 1];
   string sig = symbol + "|" + tfStr + "|" + IntegerToString((long)lastBar.time) + "|"
              + DoubleToString(lastBar.open, digits) + "|" + DoubleToString(lastBar.high, digits) + "|"
              + DoubleToString(lastBar.low, digits) + "|" + DoubleToString(lastBar.close, digits) + "|"
              + IntegerToString((long)lastBar.tick_volume);
   if(sig == g_lastFastSig) return;

   string json = "{\"isChartRequest\":true,\"isChartDelta\":true,\"symbol\":\"" + symbol + "\",\"timeframe\":\"" + tfStr + "\",\"candles\":[";
   for(int i = 0; i < copied; i++)
   {
      if(i > 0) json += ",";
      long vol = (rates[i].real_volume > 0) ? (long)rates[i].real_volume : (long)rates[i].tick_volume;
      json += "{\"time\":" + IntegerToString((long)rates[i].time)
            + ",\"timeLabel\":\"" + TimeToString(rates[i].time, TIME_DATE|TIME_MINUTES) + "\""
            + ",\"open\":" + DoubleToString(rates[i].open, digits)
            + ",\"high\":" + DoubleToString(rates[i].high, digits)
            + ",\"low\":" + DoubleToString(rates[i].low, digits)
            + ",\"close\":" + DoubleToString(rates[i].close, digits)
            + ",\"volume\":" + IntegerToString(vol)
            + "}";
   }
   json += "]}";

   string url = InpEndpointUrl + "/api/mt5-sync/" + InpChannelId;
   string headers = "Content-Type: application/json\r\nX-Sync-Token: " + InpToken + "\r\n";
   char data[];
   int len = StringToCharArray(json, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(len <= 1) return;
   ArrayResize(data, len - 1);
   char result[];
   string resultHeaders = "";
   ResetLastError();
   int status = WebRequest("POST", url, headers, 500, data, result, resultHeaders);
   if(status >= 200 && status < 300)
   {
      g_lastFastSig = sig;
      g_fastBackoffUntilMs = 0;
   }
   else
   {
      g_fastBackoffUntilMs = GetTickCount() + 3000;
   }
}

string g_tempSyms[];
int g_tempSymIdle[];

void TrackTempSymbol(const string sym)
{
   if(sym == "") return;
   int n = ArraySize(g_tempSyms);
   for(int i = 0; i < n; i++)
   {
      if(g_tempSyms[i] == sym)
      {
         g_tempSymIdle[i] = 0;
         return;
      }
   }
   ArrayResize(g_tempSyms, n + 1);
   ArrayResize(g_tempSymIdle, n + 1);
   g_tempSyms[n] = sym;
   g_tempSymIdle[n] = 0;
}

void CleanupTempSymbols(const string keepSym, const int minIdleCycles)
{
   for(int i = ArraySize(g_tempSyms) - 1; i >= 0; i--)
   {
      string s = g_tempSyms[i];
      if(s == keepSym)
      {
         g_tempSymIdle[i] = 0;
         continue;
      }
      g_tempSymIdle[i]++;
      if(g_tempSymIdle[i] >= minIdleCycles)
      {
         SymbolSelect(s, false);
         if(!(bool)SymbolInfoInteger(s, SYMBOL_SELECT))
         {
            int last = ArraySize(g_tempSyms) - 1;
            if(i < last)
            {
               g_tempSyms[i] = g_tempSyms[last];
               g_tempSymIdle[i] = g_tempSymIdle[last];
            }
            ArrayResize(g_tempSyms, last);
            ArrayResize(g_tempSymIdle, last);
         }
      }
   }
}

void FetchPendingRequest()
{
   string url = InpEndpointUrl + "/api/mt5-sync/" + InpChannelId + "/pending";
   string headers = "X-Sync-Token: " + InpToken + "\r\n";

   char data[];
   char result[];
   string resultHeaders = "";

   int res = WebRequest("GET", url, headers, 3000, data, result, resultHeaders);
   if(res != 200 || ArraySize(result) <= 0) return;

   string response = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);

   // 1. Processa fila de comandos remotos
   int cKey = StringFind(response, "\"commands\"");
   if(cKey >= 0)
   {
      int cArrStart = StringFind(response, "[", cKey);
      int cArrEnd   = (cArrStart >= 0) ? FindJsonClosingDelim(response, cArrStart, '[', ']') : -1;
      if(cArrStart >= 0 && cArrEnd > cArrStart)
      {
         int cP = cArrStart + 1;
         while(cP < cArrEnd)
         {
            int s1 = StringFind(response, "{", cP);
            if(s1 < 0 || s1 >= cArrEnd) break;
            int e1 = FindJsonClosingDelim(response, s1, '{', '}');
            if(e1 < 0 || e1 > cArrEnd) break;
            ExecuteRemoteCommand(StringSubstr(response, s1, e1 - s1 + 1));
            cP = e1 + 1;
         }
      }
   }

   // 2. Processa pedidos explicitos de candles
   int rKey = StringFind(response, "\"requests\"");
   if(rKey >= 0)
   {
      int rArrStart = StringFind(response, "[", rKey);
      int rArrEnd   = (rArrStart >= 0) ? FindJsonClosingDelim(response, rArrStart, '[', ']') : -1;
      if(rArrStart >= 0 && rArrEnd > rArrStart)
      {
         int pos = rArrStart + 1;
         while(pos < rArrEnd)
         {
            int objStart = StringFind(response, "{", pos);
            if(objStart < 0 || objStart >= rArrEnd) break;
            int objEnd = FindJsonClosingDelim(response, objStart, '{', '}');
            if(objEnd < 0 || objEnd > rArrEnd) break;

            string obj = StringSubstr(response, objStart, objEnd - objStart + 1);
            string reqSymbol    = ExtractJsonString(obj, "symbol");
            string reqTimeframe = ExtractJsonString(obj, "timeframe");
            string requestId    = ExtractJsonString(obj, "requestId");
            if(requestId == "") requestId = ExtractJsonString(obj, "id");
            string reqBarsStr   = ExtractJsonString(obj, "bars");
            int reqBars = (reqBarsStr != "") ? (int)StringToInteger(reqBarsStr) : 0;
            if(reqBars <= 0) reqBars = InpMaxChartBars;
            if(reqBars < 10) reqBars = 10;
            if(reqBars > InpMaxChartBars) reqBars = InpMaxChartBars;

            if(reqSymbol != "")
            {
               string reqDate = ExtractJsonString(obj, "date");
               if(reqTimeframe == "TICKS")
               {
                  string reqFromH = ExtractJsonString(obj, "fromHour");
                  string reqToH   = ExtractJsonString(obj, "toHour");
                  if(InpLogCandleRequests || InpDebug) Print("PainelSync [TICKS REQ] Pedido recebido -> symbol=", reqSymbol, " | date=", reqDate, " | janela=", (reqFromH != "" ? reqFromH : "ALL"), "-", (reqToH != "" ? reqToH : "ALL"), " | reqId=", requestId);
                  SendTicksData(reqSymbol, requestId, reqDate, reqFromH, reqToH);
               }
               else
               {
                  ENUM_TIMEFRAMES tf = StringToTimeframe(reqTimeframe);
                  SendCandlesData(reqSymbol, tf, requestId, reqBars, false, reqDate);
               }
            }
            pos = objEnd + 1;
         }
      }
   }

   // 3. Se houver um grafico ativo em foco no painel, envia Delta incremental
   int focusPos = StringFind(response, "\"activeChart\"");
   bool hasFocus = false;
   if(focusPos >= 0)
   {
      int cPos = StringFind(response, ":", focusPos);
      int fStart = (cPos >= 0) ? StringFind(response, "{", cPos) : -1;
      int nPos = (cPos >= 0) ? StringFind(response, "null", cPos) : -1;
      if(fStart >= 0 && (nPos < 0 || fStart < nPos))
      {
         int fEnd = FindJsonClosingDelim(response, fStart, '{', '}');
         if(fEnd > fStart)
         {
            string fObj = StringSubstr(response, fStart, fEnd - fStart + 1);
            string fSym = ExtractJsonString(fObj, "symbol");
            string fTf  = ExtractJsonString(fObj, "timeframe");
            if(fSym != "" && fTf != "")
            {
               hasFocus = true;
               if(g_focusSymbol != fSym || g_focusTimeframe != fTf)
               {
                  g_focusSymbol = fSym;
                  g_focusTimeframe = fTf;
                  g_lastFastSig = "";
               }
               CleanupTempSymbols(fSym, 2);
               SendCandlesData(fSym, StringToTimeframe(fTf), "", 10, true);
            }
         }
      }
   }
   // 3b. Focos adicionais por aba (activeCharts)
   int acKey = StringFind(response, "\"activeCharts\"");
   if(acKey >= 0)
   {
      int acStart = StringFind(response, "[", acKey);
      int acEnd = (acStart >= 0) ? FindJsonClosingDelim(response, acStart, '[', ']') : -1;
      if(acStart >= 0 && acEnd > acStart)
      {
         int acPos = acStart + 1;
         while(acPos < acEnd)
         {
            int oStart = StringFind(response, "{", acPos);
            if(oStart < 0 || oStart >= acEnd) break;
            int oEnd = FindJsonClosingDelim(response, oStart, '{', '}');
            if(oEnd < 0 || oEnd > acEnd) break;
            string oObj = StringSubstr(response, oStart, oEnd - oStart + 1);
            string oSym = ExtractJsonString(oObj, "symbol");
            string oTf  = ExtractJsonString(oObj, "timeframe");
            if(oSym != "" && oTf != "")
            {
               if(oSym != g_focusSymbol || oTf != g_focusTimeframe)
               {
                  TrackTempSymbol(oSym);
                  SendCandlesData(oSym, StringToTimeframe(oTf), "", 10, true);
               }
            }
            acPos = oEnd + 1;
         }
      }
   }
   // 4. Alimenta candles dos robos gerenciados ativos no painel (watchSymbols)
   int wKey = StringFind(response, "\"watchSymbols\"");
   if(wKey >= 0)
   {
      int wArrStart = StringFind(response, "[", wKey);
      int wArrEnd   = (wArrStart >= 0) ? FindJsonClosingDelim(response, wArrStart, '[', ']') : -1;
      if(wArrStart >= 0 && wArrEnd > wArrStart)
      {
         int wPos = wArrStart + 1;
         while(wPos < wArrEnd)
         {
            int wObjStart = StringFind(response, "{", wPos);
            if(wObjStart < 0 || wObjStart >= wArrEnd) break;
            int wObjEnd = FindJsonClosingDelim(response, wObjStart, '{', '}');
            if(wObjEnd < 0 || wObjEnd > wArrEnd) break;
            string wObj = StringSubstr(response, wObjStart, wObjEnd - wObjStart + 1);
            string wSym = ExtractJsonString(wObj, "symbol");
            string wTf  = ExtractJsonString(wObj, "timeframe");
            if(wSym != "" && wTf != "")
            {
               TrackTempSymbol(wSym);
               SendCandlesData(wSym, StringToTimeframe(wTf), "", 80, true);
            }
            wPos = wObjEnd + 1;
         }
      }
   }

   if(!hasFocus)
   {
      g_focusSymbol = "";
      g_focusTimeframe = "";
      g_lastFastSig = "";
      if(ArraySize(g_tempSyms) > 0)
         CleanupTempSymbols("", 6);
   }
}

void FillGapsFromRealTicks(const string symbol, const ENUM_TIMEFRAMES period, MqlRates &rates[], int &total, const int maxGaps = 8)
{
   int stepSec = PeriodSeconds(period);
   if(stepSec <= 0 || total < 2 || maxGaps <= 0) return;
   bool hasGap = false;
   for(int i = 1; i < total; i++)
   {
      long diff = (long)(rates[i].time - rates[i - 1].time);
      if(diff > stepSec && diff < 36000) { hasGap = true; break; }
   }
   if(!hasGap) return;
   MqlRates rebuilt[];
   ArrayResize(rebuilt, 0, total + 128);
   int addedTotal = 0;
   int filledGaps = 0;
   for(int i = 0; i < total; i++)
   {
      if(i > 0)
      {
         long diff = (long)(rates[i].time - rates[i - 1].time);
         if(filledGaps < maxGaps && diff > stepSec && diff < 36000)
         {
            filledGaps++;
            datetime fromSec = rates[i - 1].time + stepSec;
            datetime toSec = rates[i].time - 1;
            MqlTick ticks[];
            int tCount = CopyTicksRange(symbol, ticks, COPY_TICKS_TRADE, (ulong)fromSec * 1000, (ulong)toSec * 1000 + 999);
            if(tCount <= 0) { Sleep(80); tCount = CopyTicksRange(symbol, ticks, COPY_TICKS_TRADE, (ulong)fromSec * 1000, (ulong)toSec * 1000 + 999); }
            if(tCount > 0)
            {
               datetime curBarTime = 0;
               MqlRates bar;
               ZeroMemory(bar);
               bool hasBar = false;
               for(int t = 0; t < tCount; t++)
               {
                  double px = ticks[t].last;
                  if(px <= 0.0) continue;
                  datetime bTime = (datetime)(ticks[t].time - (ticks[t].time % stepSec));
                  if(bTime < fromSec || bTime > toSec) continue;
                  if(!hasBar || bTime != curBarTime)
                  {
                     if(hasBar)
                     {
                        int n = ArraySize(rebuilt);
                        ArrayResize(rebuilt, n + 1, 64);
                        rebuilt[n] = bar;
                        addedTotal++;
                     }
                     curBarTime = bTime;
                     ZeroMemory(bar);
                     bar.time = bTime;
                     bar.open = px;
                     bar.high = px;
                     bar.low = px;
                     bar.close = px;
                     bar.tick_volume = 1;
                     bar.real_volume = (long)ticks[t].volume;
                     hasBar = true;
                  }
                  else
                  {
                     if(px > bar.high) bar.high = px;
                     if(px < bar.low) bar.low = px;
                     bar.close = px;
                     bar.tick_volume += 1;
                     bar.real_volume += (long)ticks[t].volume;
                  }
               }
               if(hasBar)
               {
                  int n = ArraySize(rebuilt);
                  ArrayResize(rebuilt, n + 1, 64);
                  rebuilt[n] = bar;
                  addedTotal++;
               }
            }
         }
      }
      int idx = ArraySize(rebuilt);
      ArrayResize(rebuilt, idx + 1, 64);
      rebuilt[idx] = rates[i];
   }
   if(addedTotal > 0)
   {
      ArrayCopy(rates, rebuilt);
      total = ArraySize(rates);
   }
}
int CopyAndRepairRates(const string symbol, const ENUM_TIMEFRAMES period, const int barsCount, const string targetDate, MqlRates &outRates[])
{
   int stepSec = PeriodSeconds(period);

   // Caminho preferencial: copia direto o timeframe pedido.
   // Evita baixar milhares de velas M1 (CopyRates bloqueante) e disparar
   // centenas de CopyTicksRange em simbolos sinteticos (ex.: WDO@N), que
   // travavam o EA por varios minutos e devolviam menos velas que o pedido.
   MqlRates direct[]; ArraySetAsSeries(direct, false);
   int directTotal = 0;
   if(StringFind(targetDate, "from:") == 0)
   {
      string fromStr = StringSubstr(targetDate, 5);
      datetime dStart = StringToTime(fromStr + " 00:00:00");
      datetime dEnd   = TimeCurrent();
      if(dStart <= 0 || dEnd < dStart) return 0;
      directTotal = CopyRates(symbol, period, dStart, dEnd, direct);
   }
   else if(targetDate != "")
   {
      datetime dStart = StringToTime(targetDate + " 00:00:00");
      datetime dEnd   = StringToTime(targetDate + " 23:59:59");
      if(dStart <= 0 || dEnd < dStart) return 0;
      directTotal = CopyRates(symbol, period, dStart, dEnd, direct);
   }
   else directTotal = CopyRates(symbol, period, 0, barsCount, direct);

   if(directTotal > 0)
   {
      int gapCap = (period <= PERIOD_M1) ? 0 : 8;
      FillGapsFromRealTicks(symbol, period, direct, directTotal, gapCap);
      if(targetDate == "" && directTotal > barsCount)
      {
         MqlRates sliced[];
         ArrayCopy(sliced, direct, 0, directTotal - barsCount, barsCount);
         ArrayFree(direct); ArrayCopy(direct, sliced);
         directTotal = barsCount;
      }
      ArrayFree(outRates); ArrayCopy(outRates, direct);
      return directTotal;
   }

   // Fallback: reconstroi a partir de M1 somente quando o timeframe direto
   // nao retornou nada (historico do TF ainda nao sincronizado).
   bool canBuildFromM1 = (period > PERIOD_M1 && stepSec > 60 && stepSec <= 14400 && (stepSec % 60) == 0);
   if(!canBuildFromM1) return 0;
   int mult = stepSec / 60;
   int fetchCount = MathMin(15000, barsCount * mult + mult);
   MqlRates raw[]; ArraySetAsSeries(raw, false);
   int total = 0;
   if(targetDate != "")
   {
      datetime dStart = StringToTime(targetDate + " 00:00:00");
      datetime dEnd   = StringToTime(targetDate + " 23:59:59");
      if(dStart > 0 && dEnd >= dStart) total = CopyRates(symbol, PERIOD_M1, dStart, dEnd, raw);
   }
   else total = CopyRates(symbol, PERIOD_M1, 0, fetchCount, raw);
   if(total <= 0) return 0;
   ArrayResize(outRates, 0, (total / mult) + 16);
   datetime curBucket = 0;
   MqlRates agg; ZeroMemory(agg); bool hasAgg = false;
   for(int i = 0; i < total; i++)
   {
      datetime bucket = (datetime)(raw[i].time - (raw[i].time % stepSec));
      if(!hasAgg || bucket != curBucket)
      {
         if(hasAgg)
         {
            int n = ArraySize(outRates); ArrayResize(outRates, n + 1, 64);
            outRates[n] = agg;
         }
         curBucket = bucket;
         ZeroMemory(agg);
         agg.time = bucket;
         agg.open = raw[i].open;
         agg.high = raw[i].high;
         agg.low  = raw[i].low;
         agg.close = raw[i].close;
         agg.tick_volume = raw[i].tick_volume;
         agg.real_volume = raw[i].real_volume;
         hasAgg = true;
      }
      else
      {
         if(raw[i].high > agg.high) agg.high = raw[i].high;
         if(raw[i].low < agg.low) agg.low = raw[i].low;
         agg.close = raw[i].close;
         agg.tick_volume += raw[i].tick_volume;
         agg.real_volume += raw[i].real_volume;
      }
   }
   if(hasAgg)
   {
      int n = ArraySize(outRates); ArrayResize(outRates, n + 1, 64);
      outRates[n] = agg;
   }
   int aggTotal = ArraySize(outRates);
   if(targetDate == "" && aggTotal > barsCount)
   {
      MqlRates sliced[];
      ArrayCopy(sliced, outRates, 0, aggTotal - barsCount, barsCount);
      ArrayFree(outRates); ArrayCopy(outRates, sliced);
      aggTotal = barsCount;
   }
   return aggTotal;
}
void SendTicksData(const string symbol, const string requestId, const string targetDate, const string fromHour = "", const string toHour = "")
{
   bool wasSelected = (bool)SymbolInfoInteger(symbol, SYMBOL_SELECT);
   if(!wasSelected && !SymbolSelect(symbol, true))
   {
      Print("PainelSync [TICKS] Falha ao selecionar simbolo: ", symbol);
      return;
   }

   string useDate = (targetDate != "") ? targetDate : TimeToString(TimeCurrent(), TIME_DATE);
   StringReplace(useDate, "-", ".");
   string startClock = (fromHour != "") ? (fromHour + ":00:00") : "00:00:00";
   string endClock   = (toHour != "")   ? (toHour + ":59:59")   : "23:59:59";
   datetime dStart = StringToTime(useDate + " " + startClock);
   datetime dEnd   = StringToTime(useDate + " " + endClock);
   if(dStart <= 0 || dEnd <= dStart)
   {
      Print("PainelSync [TICKS] Janela invalida: ", useDate, " ", startClock, "-", endClock);
      return;
   }

   MqlTick ticks[];
   ArraySetAsSeries(ticks, false);
   ResetLastError();
   int total = CopyTicksRange(symbol, ticks, COPY_TICKS_TRADE, (ulong)dStart * 1000, (ulong)dEnd * 1000);
   if(total <= 0)
      total = CopyTicksRange(symbol, ticks, COPY_TICKS_ALL, (ulong)dStart * 1000, (ulong)dEnd * 1000);

   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   string json = "{\"token\":\"" + InpToken + "\""
               + ",\"channelId\":\"" + InpChannelId + "\""
               + ",\"symbol\":\"" + symbol + "\""
               + ",\"date\":\"" + targetDate + "\""
               + ",\"fromHour\":\"" + fromHour + "\"";
   if(requestId != "")
      json += ",\"requestId\":\"" + requestId + "\"";
   json += ",\"ticks\":[";

   long lastSec = -1;
   double lastPrice = -1;
   int emitted = 0;
   for(int i = 0; i < total; i++)
   {
      double p = (ticks[i].last > 0) ? ticks[i].last : ((ticks[i].bid > 0) ? ticks[i].bid : ticks[i].ask);
      if(p <= 0) continue;
      long sec = (long)(ticks[i].time_msc / 1000);
      if(sec == lastSec && MathAbs(p - lastPrice) < 1e-8) continue;
      lastSec = sec;
      lastPrice = p;
      if(emitted > 0) json += ",";
      json += "[" + IntegerToString((long)ticks[i].time_msc) + "," + DoubleToString(p, digits) + "," + IntegerToString((long)MathMax(1, (int)ticks[i].volume)) + "]";
      emitted++;
   }
   json += "]}";
   int httpCode = SendToTicksEndpoint(json);
   Print("PainelSync [TICKS] ", symbol, " (", useDate, " ", startClock, "-", endClock, ") -> brutos=", total, " | enviados=", emitted, " | HTTP=", httpCode, " | err=", GetLastError());
}

void SendCandlesData(const string symbol, const ENUM_TIMEFRAMES period, const string requestId, const int barsCount, const bool isDelta = false, const string targetDate = "")
{
   uint t0 = GetTickCount();
   string tfStr = TimeframeToShortString(period);
   if(requestId != "" && (InpLogCandleRequests || InpDebug))
      Print("PainelSync [CANDLES REQ] Pedido recebido -> symbol=", symbol, " | tf=", tfStr, " | bars=", barsCount, " | date=", (targetDate != "" ? targetDate : "LATEST"), " | reqId=", requestId);

   // Verifica se o ativo ja estava visivel na Observacao do Mercado antes
   bool wasSelected = (bool)SymbolInfoInteger(symbol, SYMBOL_SELECT);

   if(!wasSelected)
   {
      if(!SymbolSelect(symbol, true))
      {
         Print("PainelSync [CANDLES ERR] Falha ao selecionar simbolo ", symbol, " no MarketWatch (err=", GetLastError(), ") | reqId=", requestId);
         return;
      }
   }

   MqlRates rates[];
   ArraySetAsSeries(rates, false);
   int total = 0;
   datetime dStart = 0;
   datetime dEnd = 0;
   total = CopyAndRepairRates(symbol, period, barsCount, targetDate, rates);
   if(total <= 0)
   {
      Print("PainelSync [CANDLES EMPTY] 0 velas copiadas para ", symbol, " ", tfStr, " (date=", (targetDate != "" ? targetDate : "LATEST"), ", err=", GetLastError(), ") | reqId=", requestId);
      return;
   }
   {
      int stepSec = PeriodSeconds(period);
      string gapsLog = "";
      int gapCount = 0;
      for(int g = 1; g < total; g++)
      {
         long diff = (long)(rates[g].time - rates[g - 1].time);
         if(stepSec > 0 && diff > stepSec && diff < 36000)
         {
            gapCount++;
            if(gapsLog != "") gapsLog += " | ";
            gapsLog += TimeToString(rates[g - 1].time, TIME_DATE|TIME_MINUTES) + "->" + TimeToString(rates[g].time, TIME_DATE|TIME_MINUTES) + "(" + IntegerToString(diff) + "s)";
         }
      }
   }


   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   double tickSize = SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE);
   double volMin = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN);
   double volMax = SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX);
   double volStep = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   string json = "{";
   json += "\"isChartRequest\":true";
   if(tickSize > 0)
   {
      json += ",\"tickSize\":" + DoubleToString(tickSize, 8) + ",\"digits\":" + IntegerToString(digits);
      if(volMin > 0) json += ",\"volumeMin\":" + DoubleToString(volMin, 4);
      if(volMax > 0) json += ",\"volumeMax\":" + DoubleToString(volMax, 4);
      if(volStep > 0) json += ",\"volumeStep\":" + DoubleToString(volStep, 4);
   }
   if(isDelta)
      json += ",\"isChartDelta\":true";
   json += ",\"symbol\":\"" + symbol + "\"";
   if(requestId != "")
      json += ",\"requestId\":\"" + requestId + "\"";
   json += ",\"timeframe\":\"" + TimeframeToShortString(period) + "\"";
   json += ",\"candles\":[";

   for(int i = 0; i < total; i++)
   {
      if(i > 0) json += ",";
      json += "{\"time\":" + IntegerToString((long)rates[i].time)
            + ",\"timeLabel\":\"" + TimeToString(rates[i].time, TIME_DATE|TIME_MINUTES) + "\""
            + ",\"open\":" + DoubleToString(rates[i].open, digits)
            + ",\"high\":" + DoubleToString(rates[i].high, digits)
            + ",\"low\":" + DoubleToString(rates[i].low, digits)
            + ",\"close\":" + DoubleToString(rates[i].close, digits)
            + ",\"volume\":" + IntegerToString(rates[i].tick_volume)
            + "}";
   }
   json += "]}";
   if((requestId != "" && (InpLogCandleRequests || InpDebug)) || InpDebug)
      Print("PainelSync [CANDLES POST] ", symbol, " ", tfStr, " -> ", total, " velas (", TimeToString(rates[0].time, TIME_DATE|TIME_MINUTES), " .. ", TimeToString(rates[total-1].time, TIME_DATE|TIME_MINUTES), ") | bytes=", StringLen(json), " | copyMs=", (GetTickCount() - t0), " | reqId=", requestId);
   SendToServer(json);
}

//+------------------------------------------------------------------+
//| Verifica se o ativo deve entrar no catÃ¡logo do painel            |
