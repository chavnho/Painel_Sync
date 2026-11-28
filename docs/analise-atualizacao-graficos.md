# Análise da Atualização dos Gráficos

Data da análise: 2026-11-27
Escopo: candles e atualização ao vivo dos gráficos (exclui o motor de robôs em construção).

## Resumo do fluxo atual

`EA envia delta a cada ~200 ms → cache RAM no servidor → frontend faz GET /candles a cada 250 ms → merge por timestamp + auto-heal → lightweight-charts setData`

Fontes de dados:

- **Delta em tempo real do EA**: `SendFastFocusDelta` em `Painel_Sync.mq5:63-118`.
- **Cache em memória no servidor**: `chartCandlesCache` em `server.ts:90` e atualização em `server.ts:1005-1045`.
- **Leitura pelo frontend**: polling em `TradingChartView.tsx:429-513`.
- **Merge/auto-heal no cliente**: `mergeLiveCandlesWithAutoHeal` em `src/hooks/useLiveCandlesFeed.ts:17-60`.
- **Renderização**: `candleSeries.setData` em `TradingChartView.tsx:817`.

## O que está bom

- Latência baixa: o EA só reenvia quando o último candle muda (`Painel_Sync.mq5:77-81`) e o foco é renovado a cada GET (`server.ts:784`).
- Merge por `time` no servidor e no cliente evita duplicação na maioria dos casos (`server.ts:1035-1038`, `useLiveCandlesFeed.ts:42-48`).
- Fallback de candles da telemetria quando o cache não existe (`server.ts:803-817`).
- Conversão robusta para timestamp estritamente crescente no gráfico (`TradingChartView.tsx:137-196`).
- Gaps são detectados no cliente (`useLiveCandlesFeed.ts:36-40`).

## Pontos de atenção (do mais crítico ao menor)

### 1. Delta é descartado quando o cache está vazio

`server.ts:1005-1020` só aplica delta se `existing.length > 0`. Se o servidor reiniciar (cache em memória zera) ou o primeiro evento for delta (`watchSymbols`, `Painel_Sync.mq5:824`), as velas são jogadas fora. O `GET /candles` também marca foco antes de checar o cache (`server.ts:784`), então o EA começa a mandar delta que nunca popula o cache. Sem um snapshot forçado, o gráfico pode ficar congelado.

### 2. Cache sem TTL/idade

`server.ts:793-801` sempre prioriza `chartCandlesCache` e nunca valida se está velho. Se o EA parar de mandar delta (aba em background, foco expirado, falha de envio), o gráfico continua recebendo cache antigo mesmo que `robot.candles` da telemetria esteja mais novo.

### 3. Foco único por canal

`activeChartFocus` é um mapa por `channelId` (`server.ts:92`, `server.ts:784`, `server.ts:1040`). Duas abas/usuários no mesmo canal olhando ativos/timeframes diferentes competem: o último GET sobrescreve o foco e só um recebe delta em tempo real. O outro depende do cache/telemetria e pode não atualizar.

### 4. Timestamps duplicados/fora de ordem são "empurrados", não corrigidos

`TradingChartView.tsx:146-155`: se `allCandles` vier fora de ordem ou com duplicata, o código soma `tfMinutes * 60` em vez de ordenar/deduplicar. Isso cria velas em horários falsos. Hoje o merge tende a entregar ordenado, mas fontes mistas (cache + telemetria + agregação) podem furar isso.

### 5. Agregação de timeframe desalinhada

`src/utils/mt5Bridge.ts:189-215` agrupa por posição (`slice(i, i + factor)`), não por bucket de tempo. Se o histórico começar fora de um múltiplo do TF alvo (ex.: últimas 80 velas M1 começando 11:23), o M5/M15 gerado fica deslocado e com gaps agrupados incorretamente.

### 6. `setData` completo a cada atualização

`TradingChartView.tsx:817` reenvia a série inteira a cada 250 ms. Para 150–500 velas é aceitável; para séries grandes (até 35.000 no servidor) pesa e pode afetar zoom/fluidez. O ideal é `series.update()` para o último candle e `setData` só ao trocar ativo/timeframe.

### 7. `force` sync com assinatura fraca

`src/utils/mt5Bridge.ts:160-161` e `src/utils/mt5Bridge.ts:180` comparam só `firstTime:lastTime:length`. Se apenas o `close` do candle atual mudou, a assinatura é igual e o `force` pode retornar dados antigos (afeta "Testar Regra"/primeira carga, menos o polling contínuo).

### 8. Polling redundante

250 ms por aba (`TradingChartView.tsx:505-507`) contra um EA que pulsa a 200 ms e telemetria a cada 2 s (`Painel_Sync.mq5:18-19`). São ~4 req/s por aba; 1 s já seria suficiente para a maioria dos casos.

### 9. Auto-heal incompleto

Ao detectar gap, `needFullTail` só busca o cache inteiro (`TradingChartView.tsx:454-462`), não força um novo snapshot ao MT5. Se o cache também tiver o buraco, o gap permanece. O nome "auto-heal" é mais generoso que o comportamento real.

### 10. Hook `useLiveCandlesFeed` é código morto

Só as funções utilitárias são importadas (`TradingChartView.tsx:5`, `BacktestReplayView.tsx:33`); o hook em si não é usado e a lógica de auto-heal está duplicada no componente.

## Veredito

Para o uso normal (uma aba, ativo em foco, EA online), a atualização está **boa e rápida**. Os riscos reais aparecem em: reinício do servidor, aba em background/múltiplas abas, EA que para de enviar delta, e troca para timeframes agregados. Os itens 1, 2 e 3 são os que mais podem causar "gráfico congelado"; 4 e 5 podem causar "velas em horário errado".

## Correções sugeridas (sem tocar no motor de robôs)

1. Inicializar o cache quando o delta chegar com cache vazio (em vez de exigir `existing.length > 0`).
2. Adicionar TTL/idade máxima ao cache e cair para `robot.candles` quando estiver vencido.
3. Tornar o foco por cliente/aba (ou aceitar múltiplos focos por canal).
4. Ordenar e deduplicar por `time` antes de gerar os `utcTime`, sem deslocar timestamps.
5. Agregar candles por bucket de tempo (`floor(time / tfSec)`), não por posição.
6. Usar `series.update()` para o último candle e reservar `setData` para troca de ativo/timeframe.
7. Incluir `close`/`high`/`low` na assinatura do `force` sync.
8. Reduzir o polling para ~1 s e apoiar-se mais no SSE.
9. No auto-heal, disparar `syncCandlesWithMt5(force: true)` quando houver gap real.
10. Remover o hook não utilizado ou centralizar nele a lógica de auto-heal.
