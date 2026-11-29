#pragma once
////////////////////////////////////////////////////////////////////////////////////////////////////////////
////////////////////////////////////////////////////////////////////////////////////////////////////////////

//+------------------------------------------------------------------+
//|                                                  Painel_Sync.mq5 |
//|                               Copyright (c) 2026, Painel Sync    |
//+------------------------------------------------------------------+
#property copyright "Painel Sync"
#property version   "2.04"
#property service

input group "=== 1. Conexao e Autenticacao ==="
input string          InpEndpointUrl         = "http://127.0.0.1:3000"; // URL do Servidor Painel Sync
input string          InpChannelId           = "ps_950f4jzchg";          // ID do Canal da Sessao
input string          InpToken               = "tk_4r7ay6gleb3jtko69d";    // Token de Autenticacao

input group "=== 2. Sincronizacao e Historico ==="
input int             InpSyncIntervalSec     = 2;                       // Intervalo de Envio (segundos)
input int             InpTelemetryRefreshSec = 5;                       // Reenvio completo da telemetria mesmo sem mudanca (s)
input int             InpFastFeedMs          = 200;                     // Pulso Rapido do Grafico em Foco (ms, 0 = off)
input int             InpMaxChartBars        = 1000;                    // Maximo de Candles por Grafico
input int             InpHistoryBackfillDays = 90;                      // Dias de Historico Retroativo (0 = desativa)
input bool            InpIncludeManual       = true;
input bool            InpRequireHardStop     = true;                      // Exigir Stop Loss fisico em OPEN_ORDER                    // Incluir Operacoes Manuais (Magic = 0)
input ENUM_TIMEFRAMES InpDefaultTimeframe    = PERIOD_CURRENT;          // Timeframe Padrao (Service / sem grafico)

input group "=== 3. Logs na Aba Experts ==="
input bool            InpLogOrders           = true;                    // Logar Abertura/Cancelamento de Ordens
input bool            InpLogPositions        = true;                    // Logar Abertura/Fechamento de Posicoes
input bool            InpLogConnection       = true;                    // Logar Catalogo e Contratos Vigentes
input bool            InpLogCandleRequests   = true;                    // Logar Pedidos de Candles e Ticks
input bool            InpLogServer           = false;                   // Logar Heartbeat HTTP a cada 2s (Verboso)
input bool            InpDebug               = false;                   // Modo Depuracao Detalhado

ulong g_prevPosTickets[];
string g_prevPosDesc[];
ulong g_prevOrdTickets[];
string g_prevOrdDesc[];
bool g_stateInitialized = false;
bool g_historySynced = false;
datetime g_lastHistoryRetry = 0;

struct RobotSummary
{
   long     magic;
   string   robotId;
   string   name;
   string   symbol;
   bool     hasPosition;
   string   posJson;
   string   ordersJson;
   int      ordersCount;
   string   tradesJson;
   int      tradesCount;
   double   realizedPnl;
   double   floatingPnl;
};

datetime g_lastSymbolsReport = 0;
string   g_focusSymbol = "";
string   g_focusTimeframe = "";
string   g_lastFastSig = "";
uint     g_fastBackoffUntilMs = 0;
long     g_lastDealTicket = 0;
datetime g_lastTelemetryFullAt = 0;

int FindJsonClosingDelim(const string src, const int startIdx, const ushort openCh, const ushort closeCh)
{
   int len = StringLen(src);
   if(startIdx < 0 || startIdx >= len || StringGetCharacter(src, startIdx) != openCh)
      return -1;
   int depth = 0;
   bool inString = false;
   bool escaped = false;
   for(int i = startIdx; i < len; i++)
   {
      ushort ch = StringGetCharacter(src, i);
      if(inString)
      {
         if(escaped) { escaped = false; continue; }
         if(ch == '\\') { escaped = true; continue; }
         if(ch == '"') { inString = false; }
         continue;
      }
      if(ch == '"') { inString = true; continue; }
      if(ch == openCh) depth++;
      else if(ch == closeCh)
      {
         depth--;
         if(depth == 0) return i;
      }
   }
   return -1;
}

string EscapeJson(string s)
{
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   StringReplace(s, "\r", " ");
   StringReplace(s, "\n", " ");
   return s;
}

string ExtractJsonString(const string json, const string key)
{
   string pattern = "\"" + key + "\"";
   int pos = StringFind(json, pattern);
   if(pos == -1) return "";
   int start = pos + StringLen(pattern);
   int len = StringLen(json);
   while(start < len && StringGetCharacter(json, start) != ':') start++;
   start++;
   while(start < len && (StringGetCharacter(json, start) == ' ' || StringGetCharacter(json, start) == '"')) start++;
   int end = start;
   while(end < len && StringGetCharacter(json, end) != '"' && StringGetCharacter(json, end) != ',' && StringGetCharacter(json, end) != '}') end++;
   return StringSubstr(json, start, end - start);
}

ENUM_TIMEFRAMES StringToTimeframe(string tf)
{
   StringToUpper(tf);
   if(tf == "M1")  return PERIOD_M1;
   if(tf == "M2")  return PERIOD_M2;
   if(tf == "M3")  return PERIOD_M3;
   if(tf == "M5")  return PERIOD_M5;
   if(tf == "M15") return PERIOD_M15;
   if(tf == "M30") return PERIOD_M30;
   if(tf == "H1")  return PERIOD_H1;
   if(tf == "H4")  return PERIOD_H4;
   if(tf == "D1" || tf == "D")   return PERIOD_D1;
   if(tf == "W1" || tf == "W")   return PERIOD_W1;
   if(tf == "MN1" || tf == "M")  return PERIOD_MN1;
   return PERIOD_M5;
}

string TimeframeToShortString(ENUM_TIMEFRAMES period)
{
   switch(period)
   {
      case PERIOD_CURRENT: return "";
      case PERIOD_M1:  return "M1";
      case PERIOD_M2:  return "M2";
      case PERIOD_M3:  return "M3";
      case PERIOD_M5:  return "M5";
      case PERIOD_M15: return "M15";
      case PERIOD_M30: return "M30";

////////////////////////////////////////////////////////////////////////////////////////////////////////////
// ------------------------------------------- 
////////////////////////////////////////////////////////////////////////////////////////////////////////////

      case PERIOD_H1:  return "H1";
      case PERIOD_H4:  return "H4";
      case PERIOD_D1:  return "D1";
      case PERIOD_W1:  return "W1";
      case PERIOD_MN1: return "MN1";
      default:         return "M5";
   }
}
