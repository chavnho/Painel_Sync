#include "Config.mqh"
#include "HttpClient.mqh"
#include "OrderGuard.mqh"
#include "FeedDelta.mqh"
#include "Telemetry.mqh"

void OnStart()
{
   Print("PainelSync Service v2.04: Iniciando monitoramento em segundo plano no canal ", InpChannelId, "...");

   g_lastSymbolsReport = TimeCurrent();
   SendSymbolsReport();
   if(InpHistoryBackfillDays > 0)
      SyncHistoricalTrades(InpHistoryBackfillDays);
   SendAccountAndRobotsTelemetry();

   while(!IsStopped())
   {
      int waitMs = MathMax(1, InpSyncIntervalSec) * 1000;
      int fastStep = (InpFastFeedMs > 0) ? MathMax(100, InpFastFeedMs) : 200;
      for(int elapsed = 0; elapsed < waitMs && !IsStopped(); elapsed += fastStep)
      {
         Sleep(fastStep);
         if(IsStopped()) break;
         if(InpFastFeedMs > 0 && g_focusSymbol != "" && g_focusTimeframe != "")
            SendFastFocusDelta(g_focusSymbol, g_focusTimeframe);
      }
      if(IsStopped()) break;

      if(!g_historySynced && InpHistoryBackfillDays > 0 && TimeCurrent() - g_lastHistoryRetry >= 30) { g_lastHistoryRetry = TimeCurrent(); SyncHistoricalTrades(InpHistoryBackfillDays); }
      LogAccountStateChanges();
      FetchPendingRequest();
      SendAccountAndRobotsTelemetry();

      if(TimeCurrent() - g_lastSymbolsReport >= 60)
      {
         g_lastSymbolsReport = TimeCurrent();
         SendSymbolsReport();
      }
   }
   SendStopNotice();
   CleanupTempSymbols("", 0);
   Print("PainelSync Service: Monitoramento encerrado.");
}
