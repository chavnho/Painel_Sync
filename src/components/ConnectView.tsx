import { useEffect, useState } from 'react';
import React from 'react';
import { AlertTriangle, Check, CheckCircle2, Copy, Download, Globe, Info, RefreshCw, Trash2, Upload } from 'lucide-react';
import type { DashboardTelemetry, PairingAttemptEvent } from '../types/trading';
import { fetchAssembledPainelSyncMql5, saveMt5SyncCredentials, sendRemoteCommand } from '../utils/mt5Bridge';

interface ConnectViewProps {
  streamStatus: 'connecting' | 'listening' | 'error';
  telemetry: DashboardTelemetry | null;
  pairingEvents: PairingAttemptEvent[];
  onClearSession: () => void;
  creds: { channelId: string; token: string };
}
export function ConnectView({ streamStatus, telemetry, pairingEvents, onClearSession, creds }: ConnectViewProps) {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => { const id = window.setInterval(() => setNowMs(Date.now()), 1000); return () => window.clearInterval(id); }, []);
  const [copiedField, setCopiedField] = React.useState<'channelId' | 'token' | 'endpoint' | 'serviceCode' | 'eaCode' | null>(null);
  const [mqlMode, setMqlMode] = React.useState<'ea' | 'service'>('ea');
  const [pingLoading, setPingLoading] = React.useState(false);
  const [pingMsg, setPingMsg] = React.useState<string | null>(null);
  const restoreInputRef = React.useRef<HTMLInputElement | null>(null);
  const [probe, setProbe] = React.useState<{ status: 'checking' | 'reachable' | 'blocked'; httpStatus?: number; checkedAt?: string; reason?: string }>({ status: 'checking' });
  const [logFilter, setLogFilter] = React.useState<'all' | 'orders' | 'positions' | 'connection' | 'server'>('all');
  const inferCat = (ev: PairingAttemptEvent) => ev.category ?? (ev.source === 'ping' ? 'connection' : ev.source === 'mt5' ? 'connection' : 'server');
  const filteredLogs = React.useMemo(() => logFilter === 'all' ? pairingEvents : pairingEvents.filter((ev) => inferCat(ev) === logFilter), [pairingEvents, logFilter]);
  const endpointUrl = window.location.origin;

  const copyValue = async (field: 'channelId' | 'token' | 'endpoint' | 'serviceCode' | 'eaCode', value?: string) => {
    let textToCopy = value ?? '';
    if (field === 'serviceCode' || field === 'eaCode') {
      try {
        textToCopy = await fetchAssembledPainelSyncMql5({ endpointUrl, token: creds.token, channelId: creds.channelId, mode: field === 'serviceCode' ? 'service' : 'ea' });
      } catch (err) {
        alert(err instanceof Error ? err.message : 'Erro ao montar codigo MQL5 no servidor. Reinicie o npm run dev.');
        return;
      }
    }
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(textToCopy);
        ok = true;
      }
    } catch { ok = false; }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = textToCopy;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      ok = document.execCommand('copy');
      document.body.removeChild(ta);
    }
    if (ok) {
      setCopiedField(field);
      window.setTimeout(() => setCopiedField(null), 1500);
    }
  };
  const handlePingExecutor = async () => { setPingLoading(true); setPingMsg('Enviando PING ao EA Executor...'); try { const res = await sendRemoteCommand(creds.channelId, creds.token, { action: 'PING_EXECUTOR', magicNumber: 261101, symbol: 'WIN$N' }); setPingMsg((res?.ok || Boolean(res?.id)) ? 'PING enviado (' + (res.id || 'OK') + ')! Confira o HUD no grafico do MT5.' : (res.message || 'Falha ao enviar PING')); } catch (e) { setPingMsg(e instanceof Error ? e.message : String(e)); } finally { setPingLoading(false); } };
  const handleDownloadBackup = () => {
    const payload = JSON.stringify({ app: 'PainelSync', channelId: creds.channelId, token: creds.token, exportedAt: new Date().toISOString() }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `painel-sync-chave-${creds.channelId}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };
  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.item(0);
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed?.channelId || !parsed?.token) {
        alert('Arquivo de chave invalido (channelId/token ausentes).');
        return;
      }
      saveMt5SyncCredentials({ channelId: parsed.channelId, token: parsed.token });
      window.location.reload();
    } catch {
      alert('Nao foi possivel ler o arquivo JSON da chave.');
    }
  };
  const runExternalProbe = React.useCallback(async () => {
    setProbe({ status: 'checking' });
    const checkedAt = new Date().toLocaleTimeString('pt-BR');
    try {
      const res = await fetch(`/api/mt5-sync/${encodeURIComponent(creds.channelId)}/probe`, {
        method: 'GET',
        credentials: 'omit',
        redirect: 'manual',
        cache: 'no-store',
      });
      if (res.type === 'opaqueredirect' || res.status === 302 || res.status === 301) {
        setProbe({ status: 'blocked', checkedAt, reason: 'Esta URL exige login no navegador (redirecionamento 302). O MT5 sem cookies não consegue enviar dados para este endereço.' });
        return;
      }
      if (!res.ok) {
        setProbe({ status: 'blocked', checkedAt, reason: `Endpoint respondeu HTTP ${res.status} sem cookies.` });
        return;
      }
      const data = (await res.json()) as { ok?: boolean };
      if (data?.ok) {
        setProbe({ status: 'reachable', httpStatus: res.status, checkedAt });
      } else {
        setProbe({ status: 'blocked', checkedAt, reason: 'Resposta inesperada do servidor ao testar acesso sem cookies.' });
      }
    } catch {
      setProbe({ status: 'blocked', checkedAt, reason: 'Falha de rede ou bloqueio externo para requisições sem cookies.' });
    }
  }, [creds.channelId]);

  useEffect(() => { void runExternalProbe(); }, [runExternalProbe]);
  const statusColor = { connecting: 'text-blue-400', listening: 'text-emerald-400', error: 'text-rose-400' } as const;

  return (
    <div className="flex-1 overflow-y-auto p-8 space-y-8 bg-[#090D12] text-gray-100">
      <div className="max-w-4xl w-full mx-auto space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-2xl font-bold">Configuração do Robô EA</h2>
            <p className="text-gray-400 text-sm">Use as credenciais abaixo para configurar seu robô no MetaTrader 5.</p>
          </div>
          {telemetry && (
            <button type="button" onClick={onClearSession} title="Limpar dados recebidos na sessão atual" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#161D27] hover:bg-[#2A191E] border border-[#1E2633] hover:border-rose-500/40 text-xs font-medium text-gray-300 hover:text-rose-300 transition-colors cursor-pointer shrink-0">
              <Trash2 className="w-3.5 h-3.5" /><span>Limpar Sessão</span>
            </button>
          )}
        </div>
        <div className="px-4 py-3 rounded-xl bg-[#0F141C] border border-[#1E2633] flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 min-w-0">
            {probe.status === 'checking' ? (
              <Globe className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
            ) : probe.status === 'reachable' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <div className={probe.status === 'reachable' ? 'font-medium text-emerald-400' : probe.status === 'blocked' ? 'font-medium text-amber-400' : 'font-medium text-sky-300'}>
                {probe.status === 'checking' && 'Verificando alcance externo do servidor para o MetaTrader 5...'}
                {probe.status === 'reachable' && `Servidor acessível para o MT5 (HTTP ${probe.httpStatus}) · Verificado às ${probe.checkedAt}`}
                {probe.status === 'blocked' && `Atenção: bloqueio externo detectado · Verificado às ${probe.checkedAt}`}
              </div>
              <div className="text-gray-400">
                {probe.status === 'blocked'
                  ? probe.reason
                  : <>Libere <code className="font-mono text-gray-200">{endpointUrl}</code> em <span className="text-gray-300">Ferramentas → Opções → Expert Advisors → WebRequest</span> no MT5.</>}
              </div>
            </div>
          </div>
          <button type="button" onClick={() => void runExternalProbe()} disabled={probe.status === 'checking'} className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#161D27] hover:bg-[#1E2633] border border-[#1E2633] text-[11px] font-medium text-gray-300 hover:text-sky-300 transition-colors cursor-pointer disabled:opacity-50 shrink-0">
            <RefreshCw className={`w-3.5 h-3.5 ${probe.status === 'checking' ? 'animate-spin' : ''}`} />
            <span>Testar Servidor</span>
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-xl bg-[#0F141C] border border-[#1E2633] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-gray-300">Dados de Conexão</h3>
              <div className="flex items-center gap-1.5">
                <input ref={restoreInputRef} type="file" accept="application/json,.json" onChange={handleRestoreBackup} className="hidden" />
                <button type="button" onClick={handleDownloadBackup} title="Salvar backup da chave (Channel ID + Token) em disco" className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#161D27] hover:bg-[#1E2633] border border-[#1E2633] text-[11px] font-medium text-gray-300 hover:text-emerald-300 transition-colors cursor-pointer">
                  <Download className="w-3.5 h-3.5" />
                  <span>Backup</span>
                </button>
                <button type="button" onClick={() => restoreInputRef.current?.click()} title="Restaurar chave de canal a partir de backup .json" className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-[#161D27] hover:bg-[#1E2633] border border-[#1E2633] text-[11px] font-medium text-gray-300 hover:text-sky-300 transition-colors cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Restaurar</span>
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {[
                { key: 'endpoint' as const, label: 'Endpoint:', val: endpointUrl },
                { key: 'channelId' as const, label: 'Channel ID:', val: creds.channelId },
                { key: 'token' as const, label: 'Auth Token:', val: creds.token },
              ].map((item) => (
                <div key={item.key} className="flex justify-between items-center gap-2">
                  <span className="text-gray-500 text-xs">{item.label}</span>
                  <div className="flex items-center gap-2 min-w-0">
                    <code className="text-emerald-400 text-xs font-mono truncate">{item.val}</code>
                    <button type="button" onClick={() => copyValue(item.key, item.val)} title={`Copiar ${item.label}`} className="p-1 hover:bg-[#1A222D] rounded transition-colors text-gray-400 hover:text-emerald-400 shrink-0 cursor-pointer">
                      {copiedField === item.key ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between text-[11px] text-gray-400">
                <span>Arquivos obrigatórios no MetaTrader 5 (instale ambos)</span>
              </div>
              <button type="button" onClick={() => copyValue('serviceCode')} className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white transition-colors cursor-pointer">
                <span className="flex items-center gap-2">
                  {copiedField === 'serviceCode' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'serviceCode' ? 'Serviço copiado!' : '1. Copiar Serviço (Painel_Sync.mq5)'}
                </span>
                <span className="font-mono text-[10px] text-sky-100/90">MQL5\Services\</span>
              </button>
              <button type="button" onClick={() => copyValue('eaCode')} className="w-full flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white transition-colors cursor-pointer">
                <span className="flex items-center gap-2">
                  {copiedField === 'eaCode' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'eaCode' ? 'EA Executor copiado!' : '2. Copiar EA Executor (PainelSync_Executor.mq5)'}
                </span>
                <span className="font-mono text-[10px] text-emerald-100/90">MQL5\Experts\</span>
              </button>
            </div>
            <button type="button" onClick={handlePingExecutor} disabled={pingLoading} className="w-full flex items-center justify-center gap-2 py-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-xs font-semibold text-amber-300 transition-colors cursor-pointer disabled:opacity-50">{pingLoading ? 'Testando Executor EA...' : 'Testar Executor EA (Ping sem ordem)'}</button>
            {pingMsg && <div className="text-[11px] text-emerald-300 text-center">{pingMsg}</div>}
          </div>
          <div className="p-6 rounded-xl bg-[#0F141C] border border-[#1E2633] space-y-4">
          <h2 className="text-lg font-semibold flex items-center gap-2"><Info className="w-5 h-5 text-gray-400" />Conta MT5</h2>
          {telemetry?.account ? (
            <div className="divide-y divide-[#1E2633] text-sm [&>div]:py-2 [&>div:first-child]:pt-0 [&>div:last-child]:pb-0">
              {(telemetry.account.broker || telemetry.account.server) && (<div className="flex justify-between gap-4"><span className="text-gray-400">Servidor:</span><span className="font-mono text-gray-200 truncate">{telemetry.account.server || telemetry.account.broker}</span></div>)}
              <div className="flex justify-between"><span className="text-gray-400">Tipo:</span><span className={`font-mono font-bold px-1.5 py-0.5 rounded text-xs ${telemetry.account.mode === 'REAL' ? 'bg-emerald-950/60 text-emerald-400 border border-emerald-800/50' : 'bg-amber-950/60 text-amber-400 border border-amber-800/50'}`}>{telemetry.account.mode}</span></div>
              <div className="flex justify-between"><span className="text-gray-400">Modo:</span><span className="font-mono font-semibold px-1.5 py-0.5 rounded text-xs bg-[#161D27] text-gray-200 border border-[#1E2633]">{telemetry.account.marginMode ?? 'NETTING'}</span></div>
              <div className="flex justify-between"><span className="text-gray-400">Conta:</span><span className="font-mono text-gray-200">{telemetry.account.login}</span></div>
              <div className="flex justify-between"><span className="text-gray-400">Margem Disponível:</span><span className="font-mono font-semibold text-gray-100">R$ {(telemetry.account.freeMargin ?? telemetry.account.equity ?? telemetry.account.balance).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span></div>
              {telemetry.account.margin > 0 && (<div className="flex justify-between"><span className="text-gray-400">Margem Retida:</span><span className="font-mono text-amber-400">R$ {telemetry.account.margin.toLocaleString('pt-BR', { minimumFractionDigits: 2 })}</span></div>)}
            </div>
          ) : (<div className="text-sm text-gray-500 italic">Aguardando dados da conta...</div>)}
          </div>
        </div>
        <div className="p-6 rounded-xl bg-[#0F141C] border border-[#1E2633]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h2 className="text-lg font-semibold">Log de Eventos & Pareamento</h2>
            <div className="flex flex-wrap items-center gap-1 bg-[#090D12] p-1 rounded-lg border border-[#1E2633]">
              {([['all','Todos'],['orders','Ordens'],['positions','Posições'],['connection','Conexão'],['server','Servidor']] as const).map(([k, lbl]) => (
                <button key={k} type="button" onClick={() => setLogFilter(k)} className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors cursor-pointer ${logFilter === k ? 'bg-[#1F2937] text-gray-100' : 'text-gray-400 hover:text-gray-200'}`}>{lbl}</button>
              ))}
            </div>
          </div>
          <div className="space-y-2">
            {filteredLogs.length === 0 ? (<p className="text-sm text-gray-500">Nenhum evento registrado.</p>) : (
              filteredLogs.map((ev) => (
                <div key={ev.id} className={`p-3 rounded border text-xs flex justify-between items-start ${ev.outcome === 'success' ? 'border-emerald-900/50 bg-emerald-900/10' : ev.outcome === 'error' ? 'border-rose-500/30 bg-rose-900/15' : 'border-[#1E2633] bg-[#090D12]'}`}>
                  <div className="space-y-1">
                    <div className="flex items-center gap-2"><span className="font-bold uppercase">{ev.source}</span><span className="text-gray-500">|</span><span className="text-gray-300">{ev.summary}</span></div>
                    <p className="text-[10px] text-gray-400 leading-relaxed">{ev.detail}</p>
                  </div>
                  <div className="text-[10px] font-mono text-gray-500">{new Date(ev.timestamp).toLocaleTimeString('pt-BR')}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
