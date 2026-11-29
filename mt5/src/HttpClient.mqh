#pragma once
#include "Config.mqh"

int SendToTicksEndpoint(const string jsonPayload)
{
   string url = InpEndpointUrl;
   int apiPos = StringFind(url, "/api/mt5-sync/");
   if(apiPos > 0)
      url = StringSubstr(url, 0, apiPos) + "/api/mt5-sync/" + InpChannelId + "/ticks";
   else
      url = url + "/api/mt5-sync/" + InpChannelId + "/ticks";
   char post[], result[];
   string headers = "Content-Type: application/json\r\nAuthorization: Bearer " + InpToken + "\r\n";
   string resHeaders;
   ResetLastError();
   int len = StringToCharArray(jsonPayload, post, 0, StringLen(jsonPayload), CP_UTF8);
   if(len > 0 && post[len - 1] == 0) ArrayResize(post, len - 1);
   int code = WebRequest("POST", url, headers, 15000, post, result, resHeaders);
   string respPreview = (ArraySize(result) > 0) ? StringSubstr(CharArrayToString(result, 0, -1, CP_UTF8), 0, 140) : "(vazio)";
   if(InpLogCandleRequests || InpDebug) Print("PainelSync [TICKS POST] URL=", url, " | bytes=", ArraySize(post), " | HTTP=", code, " | err=", GetLastError(), " | resp=", respPreview);
   return code;
}

void SendToServer(const string jsonPayload)
{
   string url = InpEndpointUrl + "/api/mt5-sync/" + InpChannelId;
   string headers = "Content-Type: application/json\r\nX-Sync-Token: " + InpToken + "\r\n";

   char data[];
   int len = StringToCharArray(jsonPayload, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(len > 0) ArrayResize(data, len - 1);

   char result[];
   string resultHeaders = "";

   ResetLastError();
   int res = WebRequest("POST", url, headers, 3000, data, result, resultHeaders);
   if(res == -1)
   {
      Print("PainelSync: Erro WebRequest (", GetLastError(), "). Libere ", InpEndpointUrl, " em Ferramentas > Opcoes > Expert Advisors.");
   }
   else if(InpLogServer)
   {
      Print("PainelSync [HTTP] POST telemetria -> status=", res, " (", ArraySize(data), " bytes)");
   }
   if(res >= 400)
   {
      Print("PainelSync: HTTP ", res, " -> ", CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8));
   }
}

void SendHeartbeat()
{
   string url = InpEndpointUrl + "/api/mt5-sync/" + InpChannelId;
   string headers = "Content-Type: application/json\r\nX-Sync-Token: " + InpToken + "\r\n";
   string payload = "{\"event\":\"HEARTBEAT\"}";
   char data[];
   int len = StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(len <= 1) return;
   ArrayResize(data, len - 1);
   char result[];
   string resultHeaders = "";
   ResetLastError();
   int res = WebRequest("POST", url, headers, 3000, data, result, resultHeaders);
   if(res == -1)
      Print("PainelSync: Erro WebRequest heartbeat (", GetLastError(), ").");
   else if(res >= 400)
      Print("PainelSync: HTTP ", res, " (heartbeat) -> ", CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8));
}

void SendStopNotice()
{
   string url = InpEndpointUrl + "/api/mt5-sync/" + InpChannelId;
   string headers = "Content-Type: application/json\r\nX-Sync-Token: " + InpToken + "\r\n";
   string payload = "{\"event\":\"SERVICE_STOPPED\"}";
   char data[];
   int len = StringToCharArray(payload, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(len <= 1) return;
   ArrayResize(data, len - 1);
   char result[];
   string resultHeaders = "";
   WebRequest("POST", url, headers, 600, data, result, resultHeaders);
}
