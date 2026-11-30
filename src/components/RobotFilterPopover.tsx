import { useEffect, useRef, useState } from 'react';
import { Bot, Check, ChevronDown } from 'lucide-react';
import type { RobotStream } from '../types/trading';
import { INITIAL_CHART_VIEW_BARS, MAX_CHART_CANDLES, getRobotColorTheme } from '../utils/themeTokens';

interface RobotFilterPopoverProps {
  robots: Array<RobotStream>;
  selectedRobotId: string | 'ALL';
  onSelectRobot: (id: string | 'ALL') => void;
  magicColors?: Record<number, number>;
  includeHidden?: boolean;
}

export function RobotFilterPopover({
  robots,
  selectedRobotId,
  onSelectRobot,
  magicColors = {},
  includeHidden = false,
}: RobotFilterPopoverProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const visibleList = includeHidden
    ? robots
    : robots.some((r) => !r.hidden)
      ? robots.filter((r) => !r.hidden)
      : robots;

  if (visibleList.length === 0) return null;

  const selectedRobot =
    selectedRobotId !== 'ALL'
      ? robots.find((r) => r.robotId === selectedRobotId) ?? null
      : null;

  const dotColor = selectedRobot
    ? getRobotColorTheme(selectedRobot.magicNumber, magicColors).hex
    : '#10B981';

  return (
    <div ref={containerRef} className="relative flex items-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Filtrar robô em exibição"
        className={`inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
          selectedRobot
            ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/15'
            : 'bg-[#131922] border-[#1E2633] text-gray-200 hover:bg-[#18202B] hover:border-[#2E3A4B]'
        }`}
      >
        <span
          className="w-2.5 h-2.5 rounded-full shrink-0"
          style={{ backgroundColor: dotColor }}
        />
        <Bot className="w-3.5 h-3.5 text-gray-400 shrink-0 hidden sm:block" />
        <span className="truncate max-w-[120px] sm:max-w-[170px]">
          {selectedRobot ? selectedRobot.name : `Robôs (${visibleList.length})`}
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-gray-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-72 rounded-xl bg-[#0F141C] border border-[#2E3A4B] shadow-2xl py-1.5 z-50 text-xs">
          <div className="px-3 py-1.5 border-b border-[#1E2633] flex items-center justify-between text-[11px] text-gray-400">
            <span className="font-semibold text-gray-200">Filtrar Robô</span>
            <span>{visibleList.length} {visibleList.length === 1 ? 'disponível' : 'disponíveis'}</span>
          </div>

          <div className="max-h-72 overflow-y-auto py-1">
            <button
              type="button"
              onClick={() => {
                onSelectRobot('ALL');
                setOpen(false);
              }}
              className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                selectedRobotId === 'ALL'
                  ? 'bg-emerald-500/10 text-emerald-300 font-semibold'
                  : 'text-gray-200 hover:bg-[#18202B]'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                <span className="truncate">Todos os Robôs ({visibleList.length})</span>
              </span>
              {selectedRobotId === 'ALL' && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
            </button>

            <div className="my-1 border-t border-[#1E2633]" />

            {visibleList.map((r) => {
              const active = selectedRobotId === r.robotId;
              const theme = getRobotColorTheme(r.magicNumber, magicColors);
              return (
                <button
                  key={r.robotId}
                  type="button"
                  onClick={() => {
                    onSelectRobot(r.robotId);
                    setOpen(false);
                  }}
                  className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                    active
                      ? 'bg-emerald-500/10 text-emerald-300 font-semibold'
                      : 'text-gray-200 hover:bg-[#18202B]'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: theme.hex }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate">{r.name}</span>
                      <span className="block text-[10px] font-mono text-gray-400 truncate">
                        {r.symbol} • #{r.magicNumber}
                      </span>
                    </span>
                  </span>
                  {active && <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}