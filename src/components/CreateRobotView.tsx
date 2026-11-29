import { useState } from 'react';
import {
  ArrowLeft,
  Blocks,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Code2,
  Layers,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
  AlertTriangle,
} from 'lucide-react';
import type { ManagedRobot, Mt5SyncCredentials } from '../types/trading';
import { createManagedRobotApi } from '../utils/mt5Bridge';
import { importNtslStrategyPlugin } from '../engine/plugins/ntslImporter';
import { SymbolAutocomplete } from './SymbolAutocomplete';

interface CreateRobotViewProps {
  creds: Mt5SyncCredentials;
  onCreated: () => void;
  onCancel: () => void;
}

const TIMEFRAMES: Array<ManagedRobot['timeframe']> = ['M1', 'M5', 'M15', 'M30', 'H1'];

export function CreateRobotView({ creds, onCreated, onCancel }: CreateRobotViewProps) {
  const [openBlocks, setOpenBlocks] = useState<Record<number, boolean>>({ 1: true, 2: true, 3: true, 4: true, 5: true });
  const toggleBlock = (n: number) => setOpenBlocks((prev) => ({ ...prev, [n]: !prev[n] }));

  // Bloco 1: Identidade & Ativo
  const [name, setName] = useState('');
  const [symbol, setSymbol] = useState('WIN$N');
  const [timeframe, setTimeframe] = useState<ManagedRobot['timeframe']>('M5');

  // Bloco 2: Estrategia (IStrategy)
  const [strategyType, setStrategyType] = useState<ManagedRobot['strategyType']>('ema_cross');
  const [maType, setMaType] = useState<'EMA' | 'SMA'>('EMA');
  const [fastPeriod, setFastPeriod] = useState(9);
  const [slowPeriod, setSlowPeriod] = useState(21);
  const [rsiPeriod, setRsiPeriod] = useState(14);
  const [oversold, setOversold] = useState(30);
  const [overbought, setOverbought] = useState(70);
  const [lookbackBars, setLookbackBars] = useState(10);
  const [channelPoints, setChannelPoints] = useState(7);

  // Bloco 3: Risco Base
  const [volume, setVolume] = useState(1);
  const [stopPoints, setStopPoints] = useState(150);
  const [takePoints, setTakePoints] = useState(300);
  const [reverseOnOpposite, setReverseOnOpposite] = useState(true);

  // Bloco 4: Blindagem PreTradeGuard (blocos opcionais por robo)
  const [useTimeWindow, setUseTimeWindow] = useState(true);
  const [startTime, setStartTime] = useState('09:05');
  const [endTime, setEndTime] = useState('17:15');
  const [useMaxTrades, setUseMaxTrades] = useState(false);
  const [maxTradesPerDay, setMaxTradesPerDay] = useState(3);
  const [useDailyLoss, setUseDailyLoss] = useState(true);
  const [maxDailyLossBrl, setMaxDailyLossBrl] = useState(500);
  const [useDailyGain, setUseDailyGain] = useState(false);
  const [maxDailyGainBrl, setMaxDailyGainBrl] = useState(1000);

  // Bloco 5: Gestao de Posicao TradeManager (blocos opcionais por robo)
  const [useBreakEven, setUseBreakEven] = useState(false);
  const [breakEvenTrigger, setBreakEvenTrigger] = useState(100);
  const [breakEvenOffset, setBreakEvenOffset] = useState(10);
  const [useTrailing, setUseTrailing] = useState(false);
  const [trailingDistance, setTrailingDistance] = useState(80);
  const [useDoubleLot, setUseDoubleLot] = useState(false);
  const [doubleAfterLosses, setDoubleAfterLosses] = useState(2);
  const [doubleAccumulate, setDoubleAccumulate] = useState(false);
  const [useCloseTime, setUseCloseTime] = useState(true);
  const [closeTime, setCloseTime] = useState('17:45');

  // Plugin Opcional NTSL
  const [ntslCode, setNtslCode] = useState('');
  const [ntslFeedback, setNtslFeedback] = useState<{ ok: boolean; messages: string[] } | null>(null);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSelectStrategy = (next: ManagedRobot['strategyType']) => {
    setStrategyType(next);
    if (next === 'wdo_opening_zones') {
      setSymbol('WDO$N');
      setTimeframe('M5');
      setStopPoints(9.5);
      setTakePoints(6.5);
      setUseMaxTrades(true);
      setMaxTradesPerDay(1);
    }
  };

  const handleImportNtsl = () => {
    const res = importNtslStrategyPlugin(ntslCode);
    if (!res.ok) {
      setNtslFeedback({ ok: false, messages: res.warnings });
      return;
    }
    setStrategyType(res.strategyType);
    if (res.params.maType === 'SMA' || res.params.maType === 'EMA') setMaType(res.params.maType);
    if (typeof res.params.fastPeriod === 'number') setFastPeriod(res.params.fastPeriod);
    if (typeof res.params.slowPeriod === 'number') setSlowPeriod(res.params.slowPeriod);
    if (typeof res.params.rsiPeriod === 'number') setRsiPeriod(res.params.rsiPeriod);
    if (typeof res.params.oversold === 'number') setOversold(res.params.oversold);
    if (typeof res.params.overbought === 'number') setOverbought(res.params.overbought);
    if (typeof res.params.lookbackBars === 'number') setLookbackBars(res.params.lookbackBars);
    if (typeof res.riskPatch.stopPoints === 'number') setStopPoints(res.riskPatch.stopPoints);
    if (typeof res.riskPatch.takePoints === 'number') setTakePoints(res.riskPatch.takePoints);
    if (!name.trim()) setName('Robo NTSL Importado');
    setNtslFeedback({
      ok: true,
      messages: [
        `Estrategia convertida para blocos nativos (${res.strategyType}).`,
        ...res.warnings,
      ],
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg(null);
    try {
      const params: Record<string, unknown> = {
        maType,
        fastPeriod,
        slowPeriod,
        rsiPeriod,
        oversold,
        overbought,
        lookbackBars,
        channelPoints,
        maxTradesPerDay: useMaxTrades ? Math.max(1, maxTradesPerDay) : 0,
        maxDailyGainBrl: useDailyGain ? Math.max(0, maxDailyGainBrl) : 0,
        breakEvenTrigger: useBreakEven ? Math.max(1, breakEvenTrigger) : 0,
        breakEvenOffset: useBreakEven ? Math.max(0, breakEvenOffset) : 0,
        trailingDistance: useTrailing ? Math.max(1, trailingDistance) : 0,
        doubleAfterLosses: useDoubleLot ? Math.max(1, doubleAfterLosses) : 0,
        doubleAccumulate: useDoubleLot ? doubleAccumulate : false,
      };
      await createManagedRobotApi(creds.channelId, creds.token, {
        name: name.trim() || `Robo ${strategyType.toUpperCase()}`,
        symbol: symbol.trim().toUpperCase() || 'WIN$N',
        timeframe,
        enabled: false,
        environment: 'SIMULATOR',
        strategyType,
        params,
        risk: {
          volume: Math.max(0.01, volume),
          stopPoints: Math.max(0, stopPoints),
          takePoints: Math.max(0, takePoints),
          startTime: useTimeWindow ? startTime : '00:00',
          endTime: useTimeWindow ? endTime : '23:59',
          closeTime: useCloseTime ? closeTime : '23:59',
          maxDailyLossBrl: useDailyLoss ? Math.max(0, maxDailyLossBrl) : 0,
          reverseOnOpposite,
        },
      });
      onCreated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao criar robo');
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="flex-1 min-h-0 overflow-y-auto p-4 md:p-6">
      <div className="max-w-7xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E2633] pb-4">
          <div className="flex items-center gap-3">
            <button type="button" onClick={onCancel} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs font-semibold text-gray-300 hover:text-white cursor-pointer">
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Voltar para Robôs</span>
            </button>
            <div>
              <div className="flex items-center gap-2">
                <Blocks className="w-4 h-4 text-sky-400" />
                <h1 className="text-base font-bold text-gray-100">Criar Novo Robô (Montagem por Blocos)</h1>
              </div>
              <p className="text-xs text-gray-400">Encaixe apenas os blocos desejados para este robô ou importe um código NTSL (ProfitChart).</p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-sky-950/40 border border-sky-500/30 text-[11px] font-medium text-sky-300">
            Nasce no Simulador · MagicNumber AAMMNN aplicado ao promover para Produção
          </span>
        </div>

        {errorMsg && (
          <div className="rounded-xl bg-rose-950/40 border border-rose-500/40 px-4 py-3 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={handleSave} className="lg:col-span-8 space-y-4">
            <section className="rounded-xl bg-[#0F141C] border border-[#1E2633] p-4 space-y-3">
              <button type="button" onClick={() => toggleBlock(1)} className="w-full flex items-center justify-between text-left cursor-pointer"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-400"><Layers className="w-4 h-4" /><span>Bloco 1 · Identidade & Ativo</span></div><div className="flex items-center gap-2 text-[11px] text-gray-400"><span>{symbol} · {timeframe}</span>{openBlocks[1] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</div></button>{openBlocks[1] && (<div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-[#1E2633]">
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Nome do Robô</label>
                  <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex: Cruzamento WIN M5" className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                </div>
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Ativo</label>
                  <SymbolAutocomplete symbols={['WIN$N', 'WDO$N', 'IND$N', 'DOL$N', 'BIT$N', 'CCM$N', 'BGI$N', 'PETR4', 'VALE3', 'ITUB4']} selectedSymbol={symbol} onSelect={setSymbol} placeholder="Ex: WIN$N ou WDO$N" />
                </div>
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Timeframe</label>
                  <select value={timeframe} onChange={(e) => setTimeframe(e.target.value as ManagedRobot['timeframe'])} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100">
                    {TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
                  </select>
                </div>
              </div>
            )}</section>

            <section className="rounded-xl bg-[#0F141C] border border-emerald-500/30 p-4 space-y-3">
              <button type="button" onClick={() => toggleBlock(2)} className="w-full flex items-center justify-between text-left cursor-pointer"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400"><TrendingUp className="w-4 h-4" /><span>Bloco 2 · Gatilho de Entrada (Estratégia)</span></div><div className="flex items-center gap-2 text-[11px] text-gray-400"><span>{strategyType}</span>{openBlocks[2] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</div></button>{openBlocks[2] && (<div className="space-y-3 pt-2 border-t border-[#1E2633]"><div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {[
                  { id: 'ema_cross', label: 'Cruzamento Médias' },
                  { id: 'rsi_reversal', label: 'Reversão IFR (RSI)' },
                  { id: 'breakout', label: 'Rompimento Canal' },
                  { id: 'wdo_opening_zones', label: 'Abertura WDO 5 Zonas' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSelectStrategy(opt.id as ManagedRobot['strategyType'])}
                    className={`px-3 py-2 rounded-lg border text-xs font-semibold text-left transition-colors cursor-pointer ${strategyType === opt.id ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300' : 'bg-[#161C25] border-[#1E2633] text-gray-400 hover:text-gray-200'}`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {strategyType === 'ema_cross' && (
                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Tipo Média</label>
                    <select value={maType} onChange={(e) => setMaType(e.target.value as 'EMA' | 'SMA')} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100">
                      <option value="EMA">Exponencial (EMA)</option>
                      <option value="SMA">Aritmética (SMA)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Média Rápida</label>
                    <input type="number" min={2} value={fastPeriod} onChange={(e) => setFastPeriod(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Média Lenta</label>
                    <input type="number" min={3} value={slowPeriod} onChange={(e) => setSlowPeriod(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                </div>
              )}
              {strategyType === 'rsi_reversal' && (
                <div className="grid grid-cols-3 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Período IFR</label>
                    <input type="number" min={2} value={rsiPeriod} onChange={(e) => setRsiPeriod(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Sobrevenda (&lt;)</label>
                    <input type="number" min={5} max={45} value={oversold} onChange={(e) => setOversold(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Sobrecompra (&gt;)</label>
                    <input type="number" min={55} max={95} value={overbought} onChange={(e) => setOverbought(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                </div>
              )}
              {strategyType === 'breakout' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Velas do Canal (Lookback)</label>
                    <input type="number" min={2} value={lookbackBars} onChange={(e) => setLookbackBars(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                </div>
              )}
              {strategyType === 'wdo_opening_zones' && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Canal Interno D-1 (pts)</label>
                    <input type="number" step="0.5" min={1} value={channelPoints} onChange={(e) => setChannelPoints(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                  <div>
                    <label className="block text-[11px] text-gray-400 mb-1">Período RSI Zonas</label>
                    <input type="number" min={2} value={rsiPeriod} onChange={(e) => setRsiPeriod(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                  </div>
                </div>
              )}</div>)}
            </section>
            <section className="rounded-xl bg-[#0F141C] border border-[#1E2633] p-4 space-y-3">
              <button type="button" onClick={() => toggleBlock(3)} className="w-full flex items-center justify-between text-left cursor-pointer"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-400"><Sliders className="w-4 h-4" /><span>Bloco 3 · Lote & Alvos Base</span></div><div className="flex items-center gap-2 text-[11px] text-gray-400"><span>{volume}x · SL {stopPoints} / TP {takePoints}</span>{openBlocks[3] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</div></button>{openBlocks[3] && (<div className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end pt-2 border-t border-[#1E2633]">
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Volume (Contratos)</label>
                  <input type="number" step="1" min={1} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                </div>
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Stop Loss (pts/ticks)</label>
                  <input type="number" step="0.5" min={0} value={stopPoints} onChange={(e) => setStopPoints(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                </div>
                <div>
                  <label className="block text-[11px] text-gray-400 mb-1">Take Profit (pts/ticks)</label>
                  <input type="number" step="0.5" min={0} value={takePoints} onChange={(e) => setTakePoints(Number(e.target.value))} className="w-full px-3 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs text-gray-100" />
                </div>
                <label className="inline-flex items-center gap-2 text-xs text-gray-300 pb-2 cursor-pointer">
                  <input type="checkbox" checked={reverseOnOpposite} onChange={(e) => setReverseOnOpposite(e.target.checked)} className="rounded border-gray-600" />
                  <span>Reverter no sinal oposto</span>
                </label>
              </div>)}
            </section>

            <section className="rounded-xl bg-[#0F141C] border border-[#1E2633] p-4 space-y-3">
              <button type="button" onClick={() => toggleBlock(4)} className="w-full flex items-center justify-between text-left cursor-pointer"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-purple-400"><ShieldCheck className="w-4 h-4" /><span>Bloco 4 · Blindagem Pré-Trade (Blocos Opcionais)</span></div><div className="flex items-center gap-2 text-[11px] text-gray-400"><span>{[useTimeWindow, useMaxTrades, useDailyLoss, useDailyGain].filter(Boolean).length} ativos</span>{openBlocks[4] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</div></button>{openBlocks[4] && (<div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#1E2633]">
                <div className={`rounded-lg border p-3 space-y-2 ${useTimeWindow ? 'bg-[#161C25] border-purple-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useTimeWindow} onChange={(e) => setUseTimeWindow(e.target.checked)} />
                    <span>Janela Horária de Entrada</span>
                  </label>
                  {useTimeWindow && (
                    <div className="grid grid-cols-2 gap-2">
                      <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                      <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="px-2.5 py-1.5 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                    </div>
                  )}
                </div>

                <div className={`rounded-lg border p-3 space-y-2 ${useMaxTrades ? 'bg-[#161C25] border-purple-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useMaxTrades} onChange={(e) => setUseMaxTrades(e.target.checked)} />
                    <span>Limite de Operações / Dia</span>
                  </label>
                  {useMaxTrades && (
                    <input type="number" min={1} value={maxTradesPerDay} onChange={(e) => setMaxTradesPerDay(Number(e.target.value))} className="w-full px-2.5 py-1.5 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                  )}
                </div>

                <div className={`rounded-lg border p-3 space-y-2 ${useDailyLoss ? 'bg-[#161C25] border-purple-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useDailyLoss} onChange={(e) => setUseDailyLoss(e.target.checked)} />
                    <span>Stop Diário Máximo (R$)</span>
                  </label>
                  {useDailyLoss && (
                    <input type="number" min={0} step="50" value={maxDailyLossBrl} onChange={(e) => setMaxDailyLossBrl(Number(e.target.value))} className="w-full px-2.5 py-1.5 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                  )}
                </div>

                <div className={`rounded-lg border p-3 space-y-2 ${useDailyGain ? 'bg-[#161C25] border-purple-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useDailyGain} onChange={(e) => setUseDailyGain(e.target.checked)} />
                    <span>Meta de Ganho Diária (R$)</span>
                  </label>
                  {useDailyGain && (
                    <input type="number" min={0} step="50" value={maxDailyGainBrl} onChange={(e) => setMaxDailyGainBrl(Number(e.target.value))} className="w-full px-2.5 py-1.5 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                  )}
                </div>
              </div>
            )}</section>
            <section className="rounded-xl bg-[#0F141C] border border-[#1E2633] p-4 space-y-3">
              <button type="button" onClick={() => toggleBlock(5)} className="w-full flex items-center justify-between text-left cursor-pointer"><div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-400"><Sparkles className="w-4 h-4" /><span>Bloco 5 · Gestão de Posição & Lote (Blocos Opcionais)</span></div><div className="flex items-center gap-2 text-[11px] text-gray-400"><span>{[useBreakEven, useTrailing, useDoubleLot, useCloseTime].filter(Boolean).length} ativos</span>{openBlocks[5] ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</div></button>{openBlocks[5] && (<div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-[#1E2633]">
                <div className={`rounded-lg border p-3 space-y-2 ${useBreakEven ? 'bg-[#161C25] border-cyan-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useBreakEven} onChange={(e) => setUseBreakEven(e.target.checked)} />
                    <span>Break-Even Automático</span>
                  </label>
                  {useBreakEven && (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <span className="block text-[10px] text-gray-400">Gatilho (pts/ticks)</span>
                        <input type="number" step="0.5" min={1} value={breakEvenTrigger} onChange={(e) => setBreakEvenTrigger(Number(e.target.value))} className="w-full px-2.5 py-1 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                      </div>
                      <div>
                        <span className="block text-[10px] text-gray-400">Offset (+pts/ticks)</span>
                        <input type="number" step="0.5" min={0} value={breakEvenOffset} onChange={(e) => setBreakEvenOffset(Number(e.target.value))} className="w-full px-2.5 py-1 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                      </div>
                    </div>
                  )}
                </div>

                <div className={`rounded-lg border p-3 space-y-2 ${useTrailing ? 'bg-[#161C25] border-cyan-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useTrailing} onChange={(e) => setUseTrailing(e.target.checked)} />
                    <span>Trailing Stop (Stop Móvel)</span>
                  </label>
                  {useTrailing && (
                    <div>
                      <span className="block text-[10px] text-gray-400">Distância do Preço (pts/ticks)</span>
                      <input type="number" step="0.5" min={1} value={trailingDistance} onChange={(e) => setTrailingDistance(Number(e.target.value))} className="w-full px-2.5 py-1 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                    </div>
                  )}
                </div>

                <div className={`rounded-lg border p-3 space-y-2 ${useDoubleLot ? 'bg-[#161C25] border-cyan-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useDoubleLot} onChange={(e) => setUseDoubleLot(e.target.checked)} />
                    <span>Dobra de Mão Controlada</span>
                  </label>
                  {useDoubleLot && (
                    <div className="space-y-1.5">
                      <input type="number" min={1} value={doubleAfterLosses} onChange={(e) => setDoubleAfterLosses(Number(e.target.value))} placeholder="Após N perdas" className="w-full px-2.5 py-1 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-gray-300 cursor-pointer">
                        <input type="checkbox" checked={doubleAccumulate} onChange={(e) => setDoubleAccumulate(e.target.checked)} />
                        <span>Acumular progressão (2x, 4x, 8x)</span>
                      </label>
                    </div>
                  )}
                </div>

                <div className={`rounded-lg border p-3 space-y-2 ${useCloseTime ? 'bg-[#161C25] border-cyan-500/40' : 'bg-[#121720] border-[#1E2633] opacity-70'}`}>
                  <label className="flex items-center gap-2 text-xs font-semibold text-gray-200 cursor-pointer">
                    <input type="checkbox" checked={useCloseTime} onChange={(e) => setUseCloseTime(e.target.checked)} />
                    <span>Zeragem Compulsória Fim de Dia</span>
                  </label>
                  {useCloseTime && (
                    <input type="time" value={closeTime} onChange={(e) => setCloseTime(e.target.value)} className="w-full px-2.5 py-1 rounded bg-[#0F141C] border border-[#1E2633] text-xs text-gray-100" />
                  )}
                </div>
              </div>
            )}</section>

            <div className="flex items-center justify-end gap-3 pt-1">
              <button type="button" onClick={onCancel} className="px-4 py-2 rounded-lg bg-[#161C25] border border-[#1E2633] text-xs font-semibold text-gray-300 hover:text-white cursor-pointer">
                Cancelar
              </button>
              <button type="submit" disabled={saving} className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-bold text-white cursor-pointer">
                <CheckCircle2 className="w-4 h-4" />
                <span>{saving ? 'Salvando Robô...' : 'Criar Robô no Simulador'}</span>
              </button>
            </div>
          </form>

          <aside className="lg:col-span-4 rounded-xl bg-[#0F141C] border border-[#1E2633] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              <Code2 className="w-4 h-4" />
              <span>Plugin Opcional · Importar NTSL</span>
            </div>
            <p className="text-[11px] text-gray-400 leading-relaxed">
              Cole um código de estratégia do <strong className="text-gray-200">ProfitChart (NTSL)</strong> para extrair automaticamente indicadores, períodos, stop e alvo para os blocos ao lado.
            </p>
            <textarea
              rows={10}
              value={ntslCode}
              onChange={(e) => setNtslCode(e.target.value)}
              placeholder={"// Exemplo NTSL:\nif MediaExp(9, Close) > MediaExp(21, Close) then BuyAtMarket;\nStop = 150;\nGain = 300;"}
              className="w-full p-3 rounded-lg bg-[#0A0E14] border border-[#1E2633] font-mono text-[11px] text-gray-200 focus:border-amber-500/50 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleImportNtsl}
              className="w-full py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 hover:bg-amber-500/25 text-xs font-semibold text-amber-300 cursor-pointer"
            >
              Converter NTSL para Blocos
            </button>
            {ntslFeedback && (
              <div className={`rounded-lg border p-3 text-[11px] space-y-1 ${ntslFeedback.ok ? 'bg-emerald-950/30 border-emerald-500/30 text-emerald-200' : 'bg-rose-950/30 border-rose-500/30 text-rose-200'}`}>
                {ntslFeedback.messages.map((m, i) => <div key={i}>• {m}</div>)}
              </div>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}