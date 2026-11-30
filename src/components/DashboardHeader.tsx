import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Palette, Radio, Settings2 } from 'lucide-react';
import { ThemeSettingsModal } from './ThemeSettingsModal';
import type { AccountSnapshot, DashboardView, RobotStream } from '../types/trading';
import { RobotFilterPopover } from './RobotFilterPopover';

interface DashboardHeaderProps {
  activeView: DashboardView;
  onViewChange: (view: DashboardView) => void;
  robots: Array<RobotStream>;
  selectedRobotId: string | 'ALL';
  onSelectRobot: (id: string | 'ALL') => void;
  magicColors?: Record<number, number>;
  account: AccountSnapshot | null;
  streamStatus: 'connecting' | 'listening' | 'error';
  lastSyncAt: string | null;
  serverStartedAt?: string | null;
}

const NAV_ITEMS: Array<{ id: DashboardView; label: string }> = [
  { id: 'overview', label: 'Visão Geral' },
  { id: 'charts', label: 'Gráficos' },
  { id: 'buy-sell', label: 'Compras & Vendas' },
  { id: 'operations', label: 'Operações' },
  { id: 'robots', label: 'Robôs' },
  { id: 'create-robot', label: 'Criar Robôs' },
  { id: 'simulator', label: 'Simulador' },
  { id: 'reports', label: 'Relatórios' },
];

export function DashboardHeader({
  activeView,
  onViewChange,
  robots,
  selectedRobotId,
  onSelectRobot,
  magicColors = {},
  account,
  streamStatus,
  lastSyncAt,
  serverStartedAt,
}: DashboardHeaderProps) {
  const isConnectActive = activeView === 'connect';
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [themeModalOpen, setThemeModalOpen] = useState(false);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const statusPopoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!statusPopoverOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (statusPopoverRef.current && !statusPopoverRef.current.contains(e.target as Node)) {
        setStatusPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [statusPopoverOpen]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const lastSyncMs = lastSyncAt ? Date.parse(lastSyncAt) : NaN;
  const hasLiveHeartbeat = Number.isFinite(lastSyncMs);
  const delaySec = hasLiveHeartbeat ? Math.max(0, Math.floor((nowMs - lastSyncMs) / 1000)) : null;
  const isDelayed = hasLiveHeartbeat && delaySec !== null && delaySec > 6 && delaySec <= 15;
  const isOffline = !hasLiveHeartbeat || (delaySec !== null && delaySec > 15);

  const statusText =
    streamStatus === 'error'
      ? 'Reconectando'
      : isOffline
        ? streamStatus === 'listening'
          ? 'MT5 Desligado'
          : 'Conectando'
        : isDelayed
          ? `Atraso MT5 (${delaySec}s)`
          : 'MT5 Conectado';

  const statusColorClass =
    streamStatus === 'error'
      ? 'text-rose-400'
      : isOffline
        ? 'text-gray-400'
        : isDelayed
          ? 'text-amber-400'
          : 'text-emerald-400';

  return (
    <header className="shrink-0 bg-[#0F141C] border-b border-[#1E2633]">
      <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-6">
      <button
        type="button"
        onClick={() => onViewChange('overview')}
        className="font-display text-lg font-bold tracking-tight text-gray-100 whitespace-nowrap shrink-0 cursor-pointer hover:text-white transition-colors flex items-center gap-2"
      >
        Painel Sync
        <span className="text-[10px] font-normal text-gray-500">v0.9.0</span>
      </button>

      <nav aria-label="Navegação principal" className="hidden md:flex items-center gap-7">
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onViewChange(item.id)}
              className={`py-4 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'text-gray-100 border-emerald-500'
                  : 'text-gray-400 border-transparent hover:text-gray-200 hover:border-[#334155]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <div className="shrink-0 flex items-center gap-3">
        {new Set(['overview', 'charts', 'buy-sell', 'operations', 'reports']).has(activeView) && (
          <RobotFilterPopover
            robots={robots}
            selectedRobotId={selectedRobotId}
            onSelectRobot={onSelectRobot}
            magicColors={magicColors}
          />
        )}
        <div ref={statusPopoverRef} className="relative flex items-center">
          <button
            type="button"
            onClick={() => setStatusPopoverOpen((v) => !v)}
            className="flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[#18202B] transition-colors cursor-pointer"
          >
            <span className="hidden sm:inline text-sm font-mono font-semibold text-gray-100 whitespace-nowrap">
              {account
                ? (account.broker ? account.broker.trim().split(/\s+/).slice(0, 2).join(' ') : account.server || 'MT5')
                : streamStatus === 'error'
                  ? 'Servidor offline'
                  : 'Painel Sync'}
            </span>
            <span className="inline-flex items-center gap-2 sm:gap-2.5 sm:ml-2">
              <span
                className={`w-3 h-3 rounded-full ${
                  streamStatus === 'listening'
                    ? 'bg-emerald-500'
                    : streamStatus === 'error'
                      ? 'bg-rose-500'
                      : 'bg-amber-400 animate-pulse'
                }`}
              />
              <span
                className={`w-3 h-3 rounded-full ${
                  streamStatus === 'error'
                    ? 'bg-gray-600'
                    : isOffline
                      ? 'bg-gray-500'
                      : isDelayed
                        ? 'bg-amber-500 animate-pulse'
                        : 'bg-emerald-500 animate-pulse'
                }`}
              />
            </span>
          </button>

          {statusPopoverOpen && (
            <div className="absolute right-0 top-full mt-2 w-72 rounded-xl bg-[#0F141C] border border-[#2E3A4B] shadow-2xl p-3.5 z-50 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#1E2633]">
                <span className="font-semibold text-gray-200">Status das Conexões</span>
                <span className="font-mono text-[11px] text-gray-400">
                  {account ? `${account.mode} · #${account.login}` : 'Sem conta'}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400 flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${streamStatus === 'listening' ? 'bg-emerald-500' : streamStatus === 'error' ? 'bg-rose-500' : 'bg-amber-400'}`} />
                  Servidor Node
                </span>
                <span className={`font-mono font-semibold ${streamStatus === 'listening' ? 'text-emerald-400' : streamStatus === 'error' ? 'text-rose-400' : 'text-amber-300'}`}>
                  {streamStatus === 'listening' ? 'ONLINE' : streamStatus === 'error' ? 'OFFLINE' : 'Conectando'}
                  {serverStartedAt ? ` (${new Date(serverStartedAt).toLocaleTimeString('pt-BR')})` : ''}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-gray-400 flex items-center gap-2">
                  <span className={`w-2.5 h-2.5 rounded-full ${streamStatus === 'error' ? 'bg-gray-600' : isOffline ? 'bg-gray-500' : isDelayed ? 'bg-amber-500' : 'bg-emerald-500'}`} />
                  Serviço MT5
                </span>
                <span className={`font-mono font-semibold ${statusColorClass}`}>
                  {statusText}
                  {lastSyncAt ? ` (${new Date(lastSyncAt).toLocaleTimeString('pt-BR')})` : ''}
                </span>
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onViewChange('connect')}
          title="Conectar / Configurar MT5"
          className="inline-flex items-center justify-center p-2 rounded-lg bg-transparent hover:bg-[#18202B] text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          <Settings2 className="w-3.5 h-3.5 text-slate-300" />
        </button>

        <button
          type="button"
          onClick={() => setThemeModalOpen(true)}
          title="Personalizar tema e fontes"
          className="inline-flex items-center justify-center p-2 rounded-lg bg-transparent hover:bg-[#18202B] text-slate-300 hover:text-white transition-colors cursor-pointer"
        >
          <Palette className="w-3.5 h-3.5 text-slate-300" />
        </button>
      </div>
      </div>
      <nav aria-label="Navegação mobile" className="flex md:hidden items-center gap-4 px-4 overflow-x-auto border-t border-[#1E2633]">
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onViewChange(item.id)}
              className={`py-2.5 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'text-gray-100 border-emerald-500'
                  : 'text-gray-400 border-transparent hover:text-gray-200'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
      <ThemeSettingsModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} />
    </header>
  );
}
