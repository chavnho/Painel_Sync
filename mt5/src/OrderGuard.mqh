#pragma once
#include "Config.mqh"
#include "HttpClient.mqh"

string g_processedCmdIds[];

bool IsCommandAlreadyProcessed(const string id) {
   if(id == "") return false;
   if(GlobalVariableCheck("PS_CMD_" + id)) return true;
   int n = ArraySize(g_processedCmdIds);
   for(int i = 0; i < n; i++) {
      if(g_processedCmdIds[i] == id) return true;
   }
   return false;
}

void MarkCommandProcessed(const string id) {
   if(id == "") return;
   GlobalVariableSet("PS_CMD_" + id, (double)TimeLocal());
   int n = ArraySize(g_processedCmdIds);
   if(n >= 120) {
      for(int i = 1; i < n; i++) g_processedCmdIds[i - 1] = g_processedCmdIds[i];
      g_processedCmdIds[n - 1] = id;
   } else {
      ArrayResize(g_processedCmdIds, n + 1);
      g_processedCmdIds[n] = id;
   }
}

bool HasOpenPositionForMagic(const long magic, const string sym) {
   if(magic <= 0) return false;
   for(int i = PositionsTotal() - 1; i >= 0; i--) {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      if(PositionGetInteger(POSITION_MAGIC) == magic && (sym == "" || PositionGetString(POSITION_SYMBOL) == sym)) return true;
   }
   return false;
}

void SendCommandAck(const string id, const bool ok, const ulong oTk, const ulong pTk, const uint rc, const string msg) {
   string u = InpEndpointUrl + "/api/mt5-sync/" + InpChannelId + "/commands/" + id + "/ack";
   string h = "Content-Type: application/json\r\nX-Sync-Token: " + InpToken + "\r\n";
   string m = msg; StringReplace(m, "\\", "/"); StringReplace(m, "\"", "'");
   string p = "{\"ok\":" + (ok ? "true" : "false") + ",\"orderTicket\":\"" + (oTk > 0 ? IntegerToString((long)oTk) : "") + "\",\"positionTicket\":\"" + (pTk > 0 ? IntegerToString((long)pTk) : "") + "\",\"retcode\":" + IntegerToString((int)rc) + ",\"message\":\"" + m + "\"}";
   char post[], res[]; string rH = "";
   int len = StringToCharArray(p, post, 0, WHOLE_ARRAY, CP_UTF8); if(len > 0) ArrayResize(post, len - 1);
   WebRequest("POST", u, h, 3000, post, res, rH);
}

bool ClosePosTk(const ulong tk, uint &rc, string &msg) {
   if(!PositionSelectByTicket(tk)) { rc = 10013; msg = "Nao encontrada"; return false; }
   string sym = PositionGetString(POSITION_SYMBOL); double vol = PositionGetDouble(POSITION_VOLUME);
   ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE); long mg = PositionGetInteger(POSITION_MAGIC);
   int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s);
   r.action = TRADE_ACTION_DEAL; r.position = tk; r.symbol = sym; r.volume = vol; r.magic = mg; r.deviation = 50; r.type_filling = ORDER_FILLING_RETURN;
   if(pt == POSITION_TYPE_BUY) { r.type = ORDER_TYPE_SELL; r.price = NormalizeDouble(SymbolInfoDouble(sym, SYMBOL_BID), dg); }
   else { r.type = ORDER_TYPE_BUY; r.price = NormalizeDouble(SymbolInfoDouble(sym, SYMBOL_ASK), dg); }
   bool ok = OrderSend(r, s);
   if(!ok || (s.retcode != TRADE_RETCODE_DONE && s.retcode != TRADE_RETCODE_PLACED && s.retcode != TRADE_RETCODE_DONE_PARTIAL)) { r.type_filling = ORDER_FILLING_IOC; ZeroMemory(s); ok = OrderSend(r, s); }
   rc = s.retcode; msg = s.comment;
   Print("PainelSync [CMD] Fechar #" + IntegerToString((long)tk) + " -> retcode=" + IntegerToString((int)rc) + " (" + msg + ")");
   return (ok && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED || s.retcode == TRADE_RETCODE_DONE_PARTIAL));
}

bool ForwardCommandToEaExecutor(const string id, const string obj) {
   if(!GlobalVariableCheck("PS_EXECUTOR_ALIVE")) return false;
   double lastAlive = GlobalVariableGet("PS_EXECUTOR_ALIVE");
   if((double)TimeLocal() - lastAlive > 5.0) return false;

   FolderCreate("PainelSync");
   FolderCreate("PainelSync\\cmd_inbox");
   FolderCreate("PainelSync\\cmd_ack");
   string ackPath = "PainelSync\\cmd_ack\\" + id + ".json";
   if(FileIsExist(ackPath)) FileDelete(ackPath);

   int h = FileOpen("PainelSync\\cmd_inbox\\" + id + ".json", FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h == INVALID_HANDLE) return false;
   FileWriteString(h, obj);
   FileClose(h);

   if(GlobalVariableCheck("PS_EXECUTOR_CHART_ID")) {
      long cid = (long)GlobalVariableGet("PS_EXECUTOR_CHART_ID");
      if(cid > 0) EventChartCustom(cid, 7701, 0, 0.0, id);
   }

   for(int wait = 0; wait < 50 && !IsStopped(); wait++) {
      Sleep(50);
      if(FileIsExist(ackPath)) {
         int ah = FileOpen(ackPath, FILE_READ | FILE_TXT | FILE_ANSI);
         if(ah != INVALID_HANDLE) {
            string resp = "";
            while(!FileIsEnding(ah)) resp += FileReadString(ah);
            FileClose(ah);
            FileDelete(ackPath);
            bool ok = (StringFind(resp, "\"ok\":true") >= 0);
            string oTk = ExtractJsonString(resp, "orderTicket");
            string pTk = ExtractJsonString(resp, "positionTicket");
            uint rc = (uint)StringToInteger(ExtractJsonString(resp, "retcode"));
            string msg = ExtractJsonString(resp, "message");
            SendCommandAck(id, ok, (ulong)StringToInteger(oTk), (ulong)StringToInteger(pTk), rc, msg != "" ? msg : "Executado pelo EaExecutor");
            return true;
         }
      }
   }
   SendCommandAck(id, false, 0, 0, 10012, "Timeout aguardando ACK do PainelSync_Executor");
   return true;
}

void ExecuteRemoteCommand(const string obj) {
   string id = ExtractJsonString(obj, "id"), act = ExtractJsonString(obj, "action"), sym = ExtractJsonString(obj, "symbol"), side = ExtractJsonString(obj, "side");
   string mgS = ExtractJsonString(obj, "magicNumber"), ptS = ExtractJsonString(obj, "positionTicket"), otS = ExtractJsonString(obj, "orderTicket");
   string vS = ExtractJsonString(obj, "volume"), pS = ExtractJsonString(obj, "price"), slS = ExtractJsonString(obj, "sl"), tpS = ExtractJsonString(obj, "tp");
   long tMg = (mgS != "") ? StringToInteger(mgS) : -1;
   ulong tPos = (ptS != "") ? (ulong)StringToInteger(ptS) : 0, tOrd = (otS != "") ? (ulong)StringToInteger(otS) : 0;
   double vol = (vS != "") ? StringToDouble(vS) : 0.0, prc = (pS != "") ? StringToDouble(pS) : 0.0;
   double sl = (slS != "") ? StringToDouble(slS) : 0.0, tp = (tpS != "") ? StringToDouble(tpS) : 0.0;
   if(id == "" || act == "") return;

   if(IsCommandAlreadyProcessed(id)) {
      Print("PainelSync [GUARD] Duplicado ignorado: " + id);
      SendCommandAck(id, true, 0, 0, 10009, "Ja processado");
      return;
   }
   if(ForwardCommandToEaExecutor(id, obj)) return;
   MarkCommandProcessed(id);
   if(act == "OPEN_ORDER" || act == "MODIFY_SL_TP") { SendCommandAck(id, false, 0, 0, 10016, "Bloqueado: anexe PainelSync_Executor em um grafico do MT5"); return; }

   if(act == "CLOSE_MAGIC") {
      if(tPos > 0) { uint rc = 0; string m = ""; bool ok = ClosePosTk(tPos, rc, m); SendCommandAck(id, ok, 0, tPos, rc, ok ? "Zerada" : m); return; }
      ulong tks[];
      for(int i = PositionsTotal() - 1; i >= 0; i--) { ulong tk = PositionGetTicket(i); if(tk == 0) continue; long pm = PositionGetInteger(POSITION_MAGIC); if(tMg >= 0 && pm != tMg) continue; if(tMg < 0 && pm == 0 && !InpIncludeManual) continue; if(sym != "" && PositionGetString(POSITION_SYMBOL) != sym) continue; int n = ArraySize(tks); ArrayResize(tks, n + 1); tks[n] = tk; }
      int c = 0, fail = 0; uint lrc = 10009; string lm = "Nenhuma posicao";
      for(int k = 0; k < ArraySize(tks); k++) { if(ClosePosTk(tks[k], lrc, lm)) c++; else fail++; }
      SendCommandAck(id, fail == 0, 0, 0, lrc, fail > 0 ? ("Zeradas: " + IntegerToString(c) + " | Falhas: " + IntegerToString(fail)) : (c > 0 ? ("Zeradas: " + IntegerToString(c)) : lm)); return;
   }
   if(act == "CANCEL_ORDERS" || act == "CLOSE_ALL") {
      int c = 0, failP = 0, ca = 0, failO = 0; uint rc = 10009; string m = "";
      if(act == "CLOSE_ALL") {
         ulong ap[]; for(int i = PositionsTotal() - 1; i >= 0; i--) { ulong tk = PositionGetTicket(i); if(tk == 0) continue; long pm = PositionGetInteger(POSITION_MAGIC); if(tMg >= 0 && pm != tMg) continue; if(tMg < 0 && pm == 0 && !InpIncludeManual) continue; if(sym != "" && PositionGetString(POSITION_SYMBOL) != sym) continue; int n = ArraySize(ap); ArrayResize(ap, n + 1); ap[n] = tk; }
         for(int k = 0; k < ArraySize(ap); k++) { if(ClosePosTk(ap[k], rc, m)) c++; else failP++; }
      }
      ulong ao[]; for(int i = OrdersTotal() - 1; i >= 0; i--) { ulong ot = OrderGetTicket(i); if(ot == 0 || !OrderSelect(ot)) continue; long om = OrderGetInteger(ORDER_MAGIC); if(tMg >= 0 && om != tMg) continue; if(tMg < 0 && om == 0 && !InpIncludeManual) continue; if(sym != "" && OrderGetString(ORDER_SYMBOL) != sym) continue; int n = ArraySize(ao); ArrayResize(ao, n + 1); ao[n] = ot; }
      for(int k = 0; k < ArraySize(ao); k++) { MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s); r.action = TRADE_ACTION_REMOVE; r.order = ao[k]; bool okR = OrderSend(r, s); if(okR && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED)) ca++; else { failO++; rc = s.retcode; m = s.comment; } }
      bool okAll = (failP == 0 && failO == 0);
      SendCommandAck(id, okAll, 0, 0, okAll ? 10009 : rc, "Zerado: " + IntegerToString(c) + " pos, " + IntegerToString(ca) + " ord"); return;
   }
   if(act == "MODIFY_SL_TP") {
      if(tPos > 0 && PositionSelectByTicket(tPos)) { string pSym = PositionGetString(POSITION_SYMBOL); int dg = (int)SymbolInfoInteger(pSym, SYMBOL_DIGITS); MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s); r.action = TRADE_ACTION_SLTP; r.position = tPos; r.symbol = pSym; r.sl = (sl > 0.0) ? NormalizeDouble(sl, dg) : 0.0; r.tp = (tp > 0.0) ? NormalizeDouble(tp, dg) : 0.0; bool ok = OrderSend(r, s); bool done = (ok && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED)); SendCommandAck(id, done, 0, tPos, s.retcode, done ? "SL/TP atualizado" : s.comment); return; }
      if(tOrd > 0 && OrderSelect(tOrd)) { string oSym = OrderGetString(ORDER_SYMBOL); int dg = (int)SymbolInfoInteger(oSym, SYMBOL_DIGITS); MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s); r.action = TRADE_ACTION_MODIFY; r.order = tOrd; r.price = (prc > 0.0) ? NormalizeDouble(prc, dg) : OrderGetDouble(ORDER_PRICE_OPEN); r.sl = (sl > 0.0) ? NormalizeDouble(sl, dg) : 0.0; r.tp = (tp > 0.0) ? NormalizeDouble(tp, dg) : 0.0; bool ok = OrderSend(r, s); bool done = (ok && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED)); SendCommandAck(id, done, tOrd, 0, s.retcode, done ? "Ordem modificada" : s.comment); return; }
      SendCommandAck(id, false, tOrd, tPos, 10013, "Nao encontrada"); return;
   }
   if(act == "OPEN_ORDER") {
      if(sym == "" || vol <= 0.0) { SendCommandAck(id, false, 0, 0, 10013, "Invalidos"); return; }
      if(InpRequireHardStop && sl <= 0.0) { SendCommandAck(id, false, 0, 0, 10016, "Bloqueado: SL fisico obrigatorio"); return; }
      if(tMg > 0 && HasOpenPositionForMagic(tMg, sym)) { SendCommandAck(id, false, 0, 0, 10013, "Bloqueado: robo ja posicionado"); return; }
      SymbolSelect(sym, true); MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s); int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP), minV = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN), maxV = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
      if(step > 0.0) vol = MathRound(vol / step) * step; if(minV > 0.0 && vol < minV) vol = minV; if(maxV > 0.0 && vol > maxV) vol = maxV;
      r.symbol = sym; r.volume = NormalizeDouble(vol, 2); r.magic = (tMg >= 0) ? tMg : 0; r.deviation = 50; r.type_filling = ORDER_FILLING_RETURN;
      if(sl > 0.0) r.sl = NormalizeDouble(sl, dg); if(tp > 0.0) r.tp = NormalizeDouble(tp, dg);
      if(prc <= 0.0) { r.action = TRADE_ACTION_DEAL; r.type = (side == "VENDA") ? ORDER_TYPE_SELL : ORDER_TYPE_BUY; r.price = NormalizeDouble(SymbolInfoDouble(sym, (side == "VENDA") ? SYMBOL_BID : SYMBOL_ASK), dg); }
      else { r.action = TRADE_ACTION_PENDING; r.type = (side == "VENDA") ? ORDER_TYPE_SELL_LIMIT : ORDER_TYPE_BUY_LIMIT; r.price = NormalizeDouble(prc, dg); }
      bool sent = OrderSend(r, s);
      if(!sent || (s.retcode != TRADE_RETCODE_DONE && s.retcode != TRADE_RETCODE_PLACED && s.retcode != TRADE_RETCODE_DONE_PARTIAL)) { r.type_filling = ORDER_FILLING_IOC; ZeroMemory(s); sent = OrderSend(r, s); }
      bool ok = (sent && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED || s.retcode == TRADE_RETCODE_DONE_PARTIAL));
      SendCommandAck(id, ok, s.order, s.deal, s.retcode, ok ? "Enviada" : s.comment);
   }
}
