import { useEffect, useState } from 'react';
import { AlertTriangle, Palette, Radio, Settings2 } from 'lucide-react';
import { ThemeSettingsModal } from './ThemeSettingsModal';
import type { AccountSnapshot, DashboardView } from '../types/trading';

interface DashboardHeaderProps {
  activeView: DashboardView;
  onViewChange: (view: DashboardView) => void;
  robotsCount: number;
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
  { id: 'simulator', label: 'Simulador' },
  { id: 'reports', label: 'Relatórios' },
];

export function DashboardHeader({
  activeView,
  onViewChange,
  robotsCount,
  account,
  streamStatus,
  lastSyncAt,
  serverStartedAt,
}: DashboardHeaderProps) {
  const isConnectActive = activeView === 'connect';
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [themeModalOpen, setThemeModalOpen] = useState(false);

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
    <header className="h-14 shrink-0 bg-[#0F141C] border-b border-[#1E2633] px-6 flex items-center justify-between gap-6">
      <button
        type="button"
        onClick={() => onViewChange('overview')}
        className="font-display text-lg font-bold tracking-tight text-gray-100 whitespace-nowrap shrink-0 cursor-pointer hover:text-white transition-colors flex items-center gap-2"
      >
        Painel Sync
        <span className="text-[10px] font-normal text-gray-500">v0.8.0</span>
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
        <div
          title={[
            `Servidor Node: ${streamStatus === 'listening' ? 'ONLINE' : streamStatus === 'error' ? 'OFFLINE' : 'Conectando'}${serverStartedAt ? ` (desde ${new Date(serverStartedAt).toLocaleTimeString('pt-BR')})` : ''}`,
            `Serviço MT5: ${statusText}${lastSyncAt ? ` (último pulso ${new Date(lastSyncAt).toLocaleTimeString('pt-BR')})` : ''}`,
            account ? `Conta: ${account.broker ? account.broker.split(' ').slice(0, 2).join(' ') : account.server || 'MT5'} · ${account.mode}` : 'Aguardando dados da conta',
          ].join('\n')}
          className="hidden lg:flex items-center gap-2.5 cursor-default"
        >
          <span className="text-sm font-mono font-semibold text-gray-100 whitespace-nowrap">
            {account
              ? (account.broker ? account.broker.trim().split(/\s+/).slice(0, 2).join(' ') : account.server || 'MT5')
              : streamStatus === 'error'
                ? 'Servidor offline'
                : 'Painel Sync'}
          </span>
          <span className="inline-flex items-center gap-2.5 ml-2">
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
      <ThemeSettingsModal open={themeModalOpen} onClose={() => setThemeModalOpen(false)} />
    </header>
  );
}