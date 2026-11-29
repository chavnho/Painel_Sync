//+------------------------------------------------------------------+
//|                                          PainelSync_Executor.mq5 |
//|   Expert Advisor Executor Geral do Painel Sync (Tick-a-Tick)     |
//|   Recebe sinais do Servico Painel_Sync e gerencia SL/TP/BE/Trail |
//+------------------------------------------------------------------+
#property strict
#property version   "1.00"
#property description "Executor Geral do Painel Sync: executa sinais do App e gerencia posicoes tick-a-tick (BE, Trailing, Zeragem)"

input group "Execucao & Seguranca"
input bool   InpAllowNewEntries       = true;  // Permitir novas entradas vindas do App
input bool   InpRequireHardStop       = false; // Exigir Stop Loss fisico em toda entrada
input int    InpDeviationPoints       = 50;    // Desvio maximo / slippage (pontos)
input int    InpMaxSpreadTicks        = 0;     // Spread maximo em ticks (0 = desligado)

input group "Gestao Local Tick-a-Tick"
input bool   InpEnableLocalManagement = true;  // Gerenciar SL/TP orfao, Break-Even e Trailing
input bool   InpEnableEndOfDayClose   = true;  // Executar zeragem fim de dia (closeTime)

input group "Diagnostico"
input bool   InpShowChartHud          = true;  // Mostrar painel de status no grafico
input int    InpHudFontSize           = 11;    // Tamanho da fonte do painel no grafico
input bool   InpVerboseLog            = true;  // Logs detalhados na aba Experts

struct PosRule {
   long   magic;
   string symbol;
   double initSl;
   double initTp;
   double beTrigger;
   double beOffset;
   double trailDist;
   string closeTime;
   string lastCmd;
   string lastRes;
};

PosRule g_rules[];
void SetRobotHudStatus(const long magic, const string sym, const string cmdText, const string resText) {
   if(magic <= 0) return;
   for(int i = 0; i < ArraySize(g_rules); i++) {
      if(g_rules[i].magic == magic && (sym == "" || g_rules[i].symbol == sym)) {
         if(cmdText != "") g_rules[i].lastCmd = cmdText;
         if(resText != "") g_rules[i].lastRes = resText;
         return;
      }
   }
   UpsertRule(magic, sym != "" ? sym : _Symbol, 0, 0, 0, 0, 0, "");
   int idx = ArraySize(g_rules) - 1;
   if(idx >= 0) {
      if(cmdText != "") g_rules[idx].lastCmd = cmdText;
      if(resText != "") g_rules[idx].lastRes = resText;
   }
}
string  g_lastCmdSummary = "Aguardando sinal do App...";
string  g_lastCmdStatus  = "-";
int     g_totalExecCount = 0;

void ClearChartHud() {
   ObjectsDeleteAll(0, "PS_HUD_");
   Comment("");
}

void DrawHudLabel(const string name, const int x, const int y, const string text, const color clr, const int fsize, const bool bold = false) {
   if(ObjectFind(0, name) < 0) {
      ObjectCreate(0, name, OBJ_LABEL, 0, 0, 0);
      ObjectSetInteger(0, name, OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, name, OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, name, OBJPROP_HIDDEN, true);
   }
   ObjectSetInteger(0, name, OBJPROP_XDISTANCE, x);
   ObjectSetInteger(0, name, OBJPROP_YDISTANCE, y);
   ObjectSetString(0, name, OBJPROP_FONT, bold ? "Segoe UI Semibold" : "Consolas");
   ObjectSetInteger(0, name, OBJPROP_FONTSIZE, fsize);
   ObjectSetInteger(0, name, OBJPROP_COLOR, clr);
   ObjectSetString(0, name, OBJPROP_TEXT, text);
}

void UpdateChartHud() {
   if(!InpShowChartHud) { ClearChartHud(); return; }
   int fs = MathMax(9, MathMin(18, InpHudFontSize));
   int rowH = fs + 8;
   int padX = 14, padY = 12, startX = 14, startY = 24;
   int robotRows = MathMax(1, ArraySize(g_rules));
   int boxW = MathMax(580, fs * 58);
   int boxH = padY * 2 + rowH * (6 + robotRows) + 12;

   if(ObjectFind(0, "PS_HUD_BG") < 0) {
      ObjectCreate(0, "PS_HUD_BG", OBJ_RECTANGLE_LABEL, 0, 0, 0);
      ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_CORNER, CORNER_LEFT_UPPER);
      ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_BORDER_TYPE, BORDER_FLAT);
      ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_BACK, false);
      ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_SELECTABLE, false);
      ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_HIDDEN, true);
   }
   ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_XDISTANCE, startX);
   ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_YDISTANCE, startY);
   ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_XSIZE, boxW);
   ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_YSIZE, boxH);
   ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_BGCOLOR, C'15,20,28');
   ObjectSetInteger(0, "PS_HUD_BG", OBJPROP_BORDER_COLOR, C'45,58,78');

   bool algoOn = (bool)TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) && (bool)MQLInfoInteger(MQL_TRADE_ALLOWED);
   int x = startX + padX, y = startY + padY;
   DrawHudLabel("PS_HUD_L1", x, y, "PAINEL SYNC · EA EXECUTOR GERAL", C'56,189,248', fs + 1, true);
   DrawHudLabel("PS_HUD_L2", x, y + rowH + 2, "AlgoTrading: " + (algoOn ? "ATIVO (OK)" : "BLOQUEADO") + "   |   Entradas App: " + (InpAllowNewEntries ? "LIBERADAS" : "PAUSADAS"), algoOn ? C'74,222,128' : C'248,113,113', fs);
   DrawHudLabel("PS_HUD_L3", x, y + rowH * 2 + 2, "Gestao Tick-a-Tick: " + (InpEnableLocalManagement ? "ON" : "OFF") + "   |   Regras: " + IntegerToString(ArraySize(g_rules)) + "   |   Execucoes: " + IntegerToString(g_totalExecCount), C'203,213,225', fs);
   DrawHudLabel("PS_HUD_L4", x, y + rowH * 3 + 2, "Ultimo Comando: " + g_lastCmdSummary, C'250,204,21', fs);
   DrawHudLabel("PS_HUD_L5", x, y + rowH * 4 + 2, "Resultado: " + g_lastCmdStatus, C'148,163,184', fs);
   ObjectsDeleteAll(0, "PS_HUD_R_");
   DrawHudLabel("PS_HUD_R_HDR", x, y + rowH * 5 + 8, "ROBOS SEPARADOS POR MAGIC NUMBER:", C'56,189,248', fs - 1, true);
   if(ArraySize(g_rules) == 0) {
      DrawHudLabel("PS_HUD_R_EMPTY", x, y + rowH * 6 + 8, "  [Nenhum robo acionado ainda — aguardando primeiro sinal do App]", C'100,116,139', fs - 1);
   } else {
      for(int r = 0; r < ArraySize(g_rules); r++) {
         PosRule rl = g_rules[r];
         string posTxt = "ZERADO";
         color rClr = C'203,213,225';
         for(int p = PositionsTotal() - 1; p >= 0; p--) {
            ulong ptk = PositionGetTicket(p);
            if(ptk > 0 && PositionSelectByTicket(ptk) && PositionGetInteger(POSITION_MAGIC) == rl.magic && PositionGetString(POSITION_SYMBOL) == rl.symbol) {
               bool isBuy = (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_BUY);
               double pnl = PositionGetDouble(POSITION_PROFIT);
               posTxt = (isBuy ? "COMPRA " : "VENDA ") + DoubleToString(PositionGetDouble(POSITION_VOLUME), 0) + "x (" + (pnl >= 0 ? "+" : "") + DoubleToString(pnl, 2) + ")";
               rClr = pnl >= 0 ? C'74,222,128' : C'248,113,113';
               break;
            }
         }
         string line = "  #" + IntegerToString(rl.magic) + " | " + rl.symbol + " | " + posTxt + " | BE:" + (rl.beTrigger > 0 ? "ON" : "OFF") + " TR:" + (rl.trailDist > 0 ? "ON" : "OFF") + " | " + rl.lastCmd + " -> " + rl.lastRes;
         DrawHudLabel("PS_HUD_R_" + IntegerToString(r), x, y + rowH * (6 + r) + 8, line, rClr, fs - 1);
      }
   }
   ChartRedraw(0);
}

string ExtractStr(const string json, const string key) {
   string pat = "\"" + key + "\":";
   int p = StringFind(json, pat);
   if(p < 0) return "";
   p += StringLen(pat);
   while(p < StringLen(json) && (StringGetCharacter(json, p) == ' ' || StringGetCharacter(json, p) == '\t')) p++;
   if(p >= StringLen(json)) return "";
   ushort ch = StringGetCharacter(json, p);
   if(ch == '"') {
      int q = StringFind(json, "\"", p + 1);
      if(q < 0) return "";
      return StringSubstr(json, p + 1, q - (p + 1));
   }
   int end = p;
   while(end < StringLen(json)) {
      ushort c = StringGetCharacter(json, end);
      if(c == ',' || c == '}' || c == ']' || c == ' ' || c == '\r' || c == '\n') break;
      end++;
   }
   return StringSubstr(json, p, end - p);
}

void UpsertRule(const long magic, const string sym, const double sl, const double tp, const double beTrig, const double beOff, const double trail, const string closeHHMM) {
   if(magic <= 0 || sym == "") return;
   int n = ArraySize(g_rules);
   for(int i = 0; i < n; i++) {
      if(g_rules[i].magic == magic && g_rules[i].symbol == sym) {
         g_rules[i].initSl = sl; g_rules[i].initTp = tp;
         g_rules[i].beTrigger = beTrig; g_rules[i].beOffset = beOff;
         g_rules[i].trailDist = trail; g_rules[i].closeTime = closeHHMM;
         return;
      }
   }
   ArrayResize(g_rules, n + 1);
   g_rules[n].magic = magic; g_rules[n].symbol = sym;
   g_rules[n].initSl = sl; g_rules[n].initTp = tp;
   g_rules[n].beTrigger = beTrig; g_rules[n].beOffset = beOff;
   g_rules[n].trailDist = trail; g_rules[n].closeTime = closeHHMM;
   g_rules[n].lastCmd = "-"; g_rules[n].lastRes = "-";
}

bool CloseTicket(const ulong tk, uint &rc, string &msg) {
   if(!PositionSelectByTicket(tk)) { rc = 10013; msg = "Nao encontrada"; return false; }
   string sym = PositionGetString(POSITION_SYMBOL);
   double vol = PositionGetDouble(POSITION_VOLUME);
   ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
   long mg = PositionGetInteger(POSITION_MAGIC);
   int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s);
   r.action = TRADE_ACTION_DEAL; r.position = tk; r.symbol = sym; r.volume = vol; r.magic = mg;
   r.deviation = InpDeviationPoints; r.type_filling = ORDER_FILLING_RETURN;
   if(pt == POSITION_TYPE_BUY) { r.type = ORDER_TYPE_SELL; r.price = NormalizeDouble(SymbolInfoDouble(sym, SYMBOL_BID), dg); }
   else { r.type = ORDER_TYPE_BUY; r.price = NormalizeDouble(SymbolInfoDouble(sym, SYMBOL_ASK), dg); }
   bool ok = OrderSend(r, s);
   if(!ok || (s.retcode != TRADE_RETCODE_DONE && s.retcode != TRADE_RETCODE_PLACED && s.retcode != TRADE_RETCODE_DONE_PARTIAL)) {
      r.type_filling = ORDER_FILLING_IOC; ZeroMemory(s); ok = OrderSend(r, s);
   }
   rc = s.retcode; msg = s.comment;
   return (ok && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED || s.retcode == TRADE_RETCODE_DONE_PARTIAL));
}

bool ModifyPosSlTp(const ulong tk, const string sym, const double newSl, const double newTp, uint &rc, string &msg) {
   int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s);
   r.action = TRADE_ACTION_SLTP; r.position = tk; r.symbol = sym;
   r.sl = (newSl > 0.0) ? NormalizeDouble(newSl, dg) : 0.0;
   r.tp = (newTp > 0.0) ? NormalizeDouble(newTp, dg) : 0.0;
   bool ok = OrderSend(r, s);
   rc = s.retcode; msg = s.comment;
   return (ok && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED));
}
void WriteAckFile(const string id, const bool ok, const ulong oTk, const ulong pTk, const uint rc, const string msg) {
   FolderCreate("PainelSync\\cmd_ack");
   string m = msg; StringReplace(m, "\\", "/"); StringReplace(m, "\"", "'");
   string json = "{\"ok\":" + (ok ? "true" : "false") + ",\"orderTicket\":\"" + (oTk > 0 ? IntegerToString((long)oTk) : "") + "\",\"positionTicket\":\"" + (pTk > 0 ? IntegerToString((long)pTk) : "") + "\",\"retcode\":" + IntegerToString((int)rc) + ",\"message\":\"" + m + "\"}";
   int h = FileOpen("PainelSync\\cmd_ack\\" + id + ".json", FILE_WRITE | FILE_TXT | FILE_ANSI);
   if(h != INVALID_HANDLE) { FileWriteString(h, json); FileClose(h); }
}

void ExecuteJsonCommand(const string obj) {
   string id = ExtractStr(obj, "id"), act = ExtractStr(obj, "action"), sym = ExtractStr(obj, "symbol"), side = ExtractStr(obj, "side");
   long tMg = (ExtractStr(obj, "magicNumber") != "") ? StringToInteger(ExtractStr(obj, "magicNumber")) : -1;
   ulong tPos = (ulong)StringToInteger(ExtractStr(obj, "positionTicket"));
   ulong tOrd = (ulong)StringToInteger(ExtractStr(obj, "orderTicket"));
   double vol = StringToDouble(ExtractStr(obj, "volume")), prc = StringToDouble(ExtractStr(obj, "price"));
   double sl = StringToDouble(ExtractStr(obj, "sl")), tp = StringToDouble(ExtractStr(obj, "tp"));
   double beTrig = StringToDouble(ExtractStr(obj, "beTrigger")), beOff = StringToDouble(ExtractStr(obj, "beOffset"));
   double trail = StringToDouble(ExtractStr(obj, "trailDist"));
   string closeHHMM = ExtractStr(obj, "closeTime");
   if(id == "" || act == "") return;
   MqlDateTime cdt; TimeToStruct(TimeLocal(), cdt);
   g_lastCmdSummary = StringFormat("%02d:%02d:%02d · %s %s %s (#%I64d)", cdt.hour, cdt.min, cdt.sec, act, sym, side, tMg);
   if(tMg > 0) SetRobotHudStatus(tMg, sym, StringFormat("%02d:%02d %s %s", cdt.hour, cdt.min, act, side), "Processando...");

   if(GlobalVariableCheck("PS_CMD_" + id)) { WriteAckFile(id, true, 0, 0, 10009, "Ja processado"); return; }
   GlobalVariableSet("PS_CMD_" + id, (double)TimeLocal());

   if(act == "PING_EXECUTOR") {
      if(tMg > 0) SetRobotHudStatus(tMg, sym != "" ? sym : _Symbol, StringFormat("%02d:%02d PING", cdt.hour, cdt.min), "CONECTADO OK");
      g_lastCmdStatus = "PING EXECUTOR OK (Ponte Painel_Sync -> EA funcionando)";
      UpdateChartHud();
      WriteAckFile(id, true, 0, 0, 10009, "PING OK · PainelSync_Executor ativo no grafico " + _Symbol);
      return;
      g_lastCmdStatus = "PING EXECUTOR OK (Ponte Painel_Sync -> EA funcionando)";
      UpdateChartHud();
      WriteAckFile(id, true, 0, 0, 10009, "PING OK · PainelSync_Executor ativo no grafico " + _Symbol);
      return;
   }

   if(act == "CLOSE_MAGIC") {
      if(tPos > 0) { uint rc = 0; string m = ""; bool ok = CloseTicket(tPos, rc, m); WriteAckFile(id, ok, 0, tPos, rc, ok ? "Zerada" : m); return; }
      ulong tks[];
      for(int i = PositionsTotal() - 1; i >= 0; i--) {
         ulong tk = PositionGetTicket(i); if(tk == 0) continue;
         if(tMg >= 0 && PositionGetInteger(POSITION_MAGIC) != tMg) continue;
         if(sym != "" && PositionGetString(POSITION_SYMBOL) != sym) continue;
         int n = ArraySize(tks); ArrayResize(tks, n + 1); tks[n] = tk;
      }
      int c = 0, fail = 0; uint lrc = 10009; string lm = "Nenhuma posicao";
      for(int k = 0; k < ArraySize(tks); k++) { if(CloseTicket(tks[k], lrc, lm)) c++; else fail++; }
      g_lastCmdStatus = (fail == 0 ? "ZERAGEM OK" : "ZERAGEM PARCIAL") + " (pos=" + IntegerToString(c) + ")";
      if(tMg > 0) SetRobotHudStatus(tMg, sym, "", fail == 0 ? "ZERADO OK" : "PARCIAL");
      UpdateChartHud();
      WriteAckFile(id, fail == 0, 0, 0, lrc, fail > 0 ? ("Zeradas: " + IntegerToString(c) + " | Falhas: " + IntegerToString(fail)) : (c > 0 ? ("Zeradas: " + IntegerToString(c)) : lm));
      return;
   }

   if(act == "MODIFY_SL_TP") {
      if(tPos > 0 && PositionSelectByTicket(tPos)) {
         uint rc = 0; string m = ""; bool ok = ModifyPosSlTp(tPos, PositionGetString(POSITION_SYMBOL), sl, tp, rc, m);
         WriteAckFile(id, ok, 0, tPos, rc, ok ? "SL/TP atualizado" : m); return;
      }
      WriteAckFile(id, false, tOrd, tPos, 10013, "Nao encontrada"); return;
   }

   if(act == "OPEN_ORDER") {
      if(!InpAllowNewEntries) { WriteAckFile(id, false, 0, 0, 10016, "Bloqueado no EA: InpAllowNewEntries=false"); return; }
      if(sym == "" || vol <= 0.0) { WriteAckFile(id, false, 0, 0, 10013, "Invalidos"); return; }
      if(InpRequireHardStop && sl <= 0.0) { WriteAckFile(id, false, 0, 0, 10016, "Bloqueado: SL obrigatorio"); return; }
      if(tMg > 0) {
         for(int i = PositionsTotal() - 1; i >= 0; i--) {
            ulong tk = PositionGetTicket(i);
            if(tk > 0 && PositionGetInteger(POSITION_MAGIC) == tMg && PositionGetString(POSITION_SYMBOL) == sym) {
               WriteAckFile(id, false, 0, 0, 10013, "Bloqueado: robo ja posicionado"); return;
            }
         }
      }
      SymbolSelect(sym, true);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      if(InpMaxSpreadTicks > 0) {
         double tkSz = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
         double sprd = SymbolInfoDouble(sym, SYMBOL_ASK) - SymbolInfoDouble(sym, SYMBOL_BID);
         if(tkSz > 0.0 && sprd > InpMaxSpreadTicks * tkSz + tkSz * 0.1) { WriteAckFile(id, false, 0, 0, 10016, "Bloqueado: spread acima de InpMaxSpreadTicks"); return; }
      }
      double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP), minV = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN), maxV = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
      if(step > 0.0) vol = MathRound(vol / step) * step;
      if(minV > 0.0 && vol < minV) vol = minV;
      if(maxV > 0.0 && vol > maxV) vol = maxV;

      MqlTradeRequest r; MqlTradeResult s; ZeroMemory(r); ZeroMemory(s);
      r.symbol = sym; r.volume = NormalizeDouble(vol, 2); r.magic = (tMg >= 0) ? tMg : 0;
      r.deviation = InpDeviationPoints; r.type_filling = ORDER_FILLING_RETURN;
      if(sl > 0.0) r.sl = NormalizeDouble(sl, dg);
      if(tp > 0.0) r.tp = NormalizeDouble(tp, dg);
      if(prc <= 0.0) {
         r.action = TRADE_ACTION_DEAL; r.type = (side == "VENDA") ? ORDER_TYPE_SELL : ORDER_TYPE_BUY;
         r.price = NormalizeDouble(SymbolInfoDouble(sym, (side == "VENDA") ? SYMBOL_BID : SYMBOL_ASK), dg);
      } else {
         r.action = TRADE_ACTION_PENDING; r.type = (side == "VENDA") ? ORDER_TYPE_SELL_LIMIT : ORDER_TYPE_BUY_LIMIT;
         r.price = NormalizeDouble(prc, dg);
      }
      bool sent = OrderSend(r, s);
      if(!sent || (s.retcode != TRADE_RETCODE_DONE && s.retcode != TRADE_RETCODE_PLACED && s.retcode != TRADE_RETCODE_DONE_PARTIAL)) {
         r.type_filling = ORDER_FILLING_IOC; ZeroMemory(s); sent = OrderSend(r, s);
      }
      bool ok = (sent && (s.retcode == TRADE_RETCODE_DONE || s.retcode == TRADE_RETCODE_PLACED || s.retcode == TRADE_RETCODE_DONE_PARTIAL));
      if(ok && tMg > 0) UpsertRule(tMg, sym, sl, tp, beTrig, beOff, trail, closeHHMM);
      g_totalExecCount += (ok ? 1 : 0);
      g_lastCmdStatus = (ok ? "EXECUTADA OK" : "FALHA: " + s.comment) + " (retcode=" + IntegerToString((int)s.retcode) + ")";
      if(tMg > 0) SetRobotHudStatus(tMg, sym, "", ok ? "OK" : "ERRO " + IntegerToString((int)s.retcode));
      UpdateChartHud();
      WriteAckFile(id, ok, s.order, s.deal, s.retcode, ok ? "Executada pelo EaExecutor" : s.comment);
   }
}
void ProcessInboxCommands() {
   FolderCreate("PainelSync\\cmd_inbox");
   string fname = "";
   long sh = FileFindFirst("PainelSync\\cmd_inbox\\*.json", fname);
   if(sh == INVALID_HANDLE) return;
   do {
      string rel = "PainelSync\\cmd_inbox\\" + fname;
      int h = FileOpen(rel, FILE_READ | FILE_TXT | FILE_ANSI);
      if(h != INVALID_HANDLE) {
         string content = "";
         while(!FileIsEnding(h)) content += FileReadString(h);
         FileClose(h);
         FileDelete(rel);
         if(StringLen(content) > 5) ExecuteJsonCommand(content);
      }
   } while(FileFindNext(sh, fname));
   FileFindClose(sh);
}

void ManagePositionsOnTick() {
   MqlDateTime dt; TimeToStruct(TimeCurrent(), dt);
   string nowHHMM = StringFormat("%02d:%02d", dt.hour, dt.min);

   for(int i = PositionsTotal() - 1; i >= 0; i--) {
      ulong tk = PositionGetTicket(i);
      if(tk == 0 || !PositionSelectByTicket(tk)) continue;
      long mg = PositionGetInteger(POSITION_MAGIC);
      string sym = PositionGetString(POSITION_SYMBOL);
      int idx = -1;
      for(int r = 0; r < ArraySize(g_rules); r++) {
         if(g_rules[r].magic == mg && g_rules[r].symbol == sym) { idx = r; break; }
      }
      if(idx < 0) continue;

      PosRule rule = g_rules[idx];
      if(InpEnableEndOfDayClose && rule.closeTime != "" && StringLen(rule.closeTime) == 5 && nowHHMM >= rule.closeTime) {
         uint rc = 0; string m = "";
         if(CloseTicket(tk, rc, m)) Print("PainelSync_Executor: Zeragem fim de dia #", tk, " (", nowHHMM, " >= ", rule.closeTime, ")");
         continue;
      }

      ENUM_POSITION_TYPE pt = (ENUM_POSITION_TYPE)PositionGetInteger(POSITION_TYPE);
      double entry = PositionGetDouble(POSITION_PRICE_OPEN);
      double curSl = PositionGetDouble(POSITION_SL);
      double curTp = PositionGetDouble(POSITION_TP);
      double curPrice = PositionGetDouble(POSITION_PRICE_CURRENT);
      double tickSz = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
      if(tickSz <= 0.0) tickSz = SymbolInfoDouble(sym, SYMBOL_POINT);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);

      if((rule.initSl > 0.0 && curSl <= 0.0) || (rule.initTp > 0.0 && curTp <= 0.0)) {
         uint rc = 0; string m = "";
         ModifyPosSlTp(tk, sym, curSl > 0.0 ? curSl : rule.initSl, curTp > 0.0 ? curTp : rule.initTp, rc, m);
         continue;
      }

      double profitDist = (pt == POSITION_TYPE_BUY) ? (curPrice - entry) : (entry - curPrice);
      double desiredSl = curSl;

      if(rule.beTrigger > 0.0 && profitDist >= rule.beTrigger) {
         double beSl = (pt == POSITION_TYPE_BUY) ? NormalizeDouble(entry + rule.beOffset, dg) : NormalizeDouble(entry - rule.beOffset, dg);
         if(pt == POSITION_TYPE_BUY && (desiredSl <= 0.0 || beSl > desiredSl + tickSz * 0.5)) desiredSl = beSl;
         if(pt == POSITION_TYPE_SELL && (desiredSl <= 0.0 || beSl < desiredSl - tickSz * 0.5)) desiredSl = beSl;
      }

      if(rule.trailDist > 0.0 && profitDist >= rule.trailDist) {
         double trSl = (pt == POSITION_TYPE_BUY) ? NormalizeDouble(curPrice - rule.trailDist, dg) : NormalizeDouble(curPrice + rule.trailDist, dg);
         if(pt == POSITION_TYPE_BUY && (desiredSl <= 0.0 || trSl > desiredSl + tickSz * 0.5)) desiredSl = trSl;
         if(pt == POSITION_TYPE_SELL && (desiredSl <= 0.0 || trSl < desiredSl - tickSz * 0.5)) desiredSl = trSl;
      }

      if(desiredSl > 0.0 && MathAbs(desiredSl - curSl) >= tickSz * 0.5) {
         uint rc = 0; string m = "";
         if(ModifyPosSlTp(tk, sym, desiredSl, curTp, rc, m))
            Print("PainelSync_Executor: SL ajustado #", tk, " -> ", DoubleToString(desiredSl, dg));
      }
   }
}

void HeartbeatExecutor() {
   GlobalVariableSet("PS_EXECUTOR_ALIVE", (double)TimeLocal());
   GlobalVariableSet("PS_EXECUTOR_CHART_ID", (double)ChartID());
}

int OnInit() {
   FolderCreate("PainelSync");
   FolderCreate("PainelSync\\cmd_inbox");
   FolderCreate("PainelSync\\cmd_ack");
   HeartbeatExecutor();
   UpdateChartHud();
   EventSetMillisecondTimer(200);
   Print("PainelSync_Executor v1.00 iniciado no grafico ", _Symbol, " (ChartID=", ChartID(), ").");
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason) {
   ClearChartHud();
   EventKillTimer();
   GlobalVariableDel("PS_EXECUTOR_ALIVE");
   GlobalVariableDel("PS_EXECUTOR_CHART_ID");
}

void OnTick() {
   HeartbeatExecutor();
   ProcessInboxCommands();
   ManagePositionsOnTick();
}

void OnTimer() {
   HeartbeatExecutor();
   ProcessInboxCommands();
   ManagePositionsOnTick();
   UpdateChartHud();
}

void OnChartEvent(const int id, const long &lparam, const double &dparam, const string &sparam) {
   if(id == CHARTEVENT_CUSTOM + 7701) {
      ProcessInboxCommands();
      ManagePositionsOnTick();
   }
}