import { useState } from "react";
import { Wifi } from "lucide-react";
import { useGetSignals, useCancelSignal } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

type StatusFilter = "All" | "Active" | "Triggered" | "Hit Tp" | "Hit Sl" | "Cancelled";

const sessionFlag: Record<string, string> = {
  London: "🇬🇧", "New York": "🇺🇸", Tokyo: "🇯🇵", Sydney: "🇦🇺",
};

function distancePips(current: number, entry: number, isJpy: boolean): { pips: number; side: "above" | "below" } {
  const mult = isJpy ? 100 : 10000;
  const raw = Math.round((entry - current) * mult);
  return { pips: Math.abs(raw), side: raw > 0 ? "below" : "above" };
}

export default function Signals() {
  const queryClient = useQueryClient();
  const { data: signals = [], isLoading } = useGetSignals({
    query: { refetchInterval: 5000 },
  });
  const { mutate: cancelSignal } = useCancelSignal();
  const [filter, setFilter] = useState<StatusFilter>("All");

  const filtered = signals.filter(s => {
    if (filter === "All") return true;
    if (filter === "Hit Tp") return s.status === "Hit TP";
    if (filter === "Hit Sl") return s.status === "Hit SL";
    return s.status === filter;
  });

  const handleCancel = (id: string) => {
    cancelSignal({ id }, {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/signals"] }),
    });
  };

  const anyLive = signals.some((s: any) => s.currentPrice !== undefined);

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold text-white">Signals</h1>
          <span className="text-xs px-2 py-0.5 rounded border border-blue-500/40 text-blue-400 font-medium">M15</span>
          <div className="flex items-center gap-1.5">
            <Wifi size={12} className={anyLive ? "text-emerald-400" : "text-gray-600"} />
            <span className={`text-xs ${anyLive ? "text-emerald-400" : "text-gray-600"}`}>
              {anyLive ? "Live · 5s" : "Connecting…"}
            </span>
          </div>
        </div>
        <div className="flex gap-1">
          {(["All", "Active", "Triggered", "Hit Tp", "Hit Sl", "Cancelled"] as StatusFilter[]).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={`px-3 py-1.5 text-xs rounded transition-colors ${
                filter === f ? "bg-white/15 text-white" : "text-gray-400 hover:text-white hover:bg-white/5"
              }`}>
              {f}
            </button>
          ))}
        </div>
      </div>

      <div className="bg-[#111827] border border-white/5 rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-40 text-gray-500 text-sm">Loading...</div>
        ) : (
          <div>
            {filtered.map((signal, i) => {
              const isJpy = signal.symbol.includes("JPY");
              const dec = isJpy ? 3 : 5;
              const currentPrice = (signal as any).currentPrice as number | undefined;
              const { pips, side } = currentPrice !== undefined
                ? distancePips(currentPrice, signal.entry, isJpy)
                : { pips: 0, side: "above" as const };
              const entryReached = currentPrice !== undefined && pips <= 5;

              return (
                <div key={signal.id}
                  className={`p-5 ${i < filtered.length - 1 ? "border-b border-white/5" : ""} ${
                    entryReached ? "bg-emerald-500/5" : ""
                  }`}>
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 flex-1 min-w-0">
                      <span className={`text-xs font-bold px-2.5 py-1 rounded mt-0.5 flex-shrink-0 ${
                        signal.direction === "BUY"
                          ? "bg-emerald-500/20 text-emerald-400"
                          : "bg-red-500/20 text-red-400"
                      }`}>{signal.direction}</span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                          <span className="text-sm font-semibold text-white">{signal.symbol}</span>
                          <span className="text-xs bg-blue-500/15 text-blue-400 border border-blue-500/30 px-1.5 py-0.5 rounded">
                            {(signal as any).timeframe ?? "M15"}
                          </span>
                          <span className="text-xs bg-white/8 text-gray-300 px-2 py-0.5 rounded">{signal.status}</span>
                          <span className="text-xs text-gray-500">
                            {sessionFlag[signal.session] ?? ""} {signal.session}
                          </span>
                          {entryReached && (
                            <span className="text-xs bg-emerald-500/20 text-emerald-400 px-2 py-0.5 rounded animate-pulse">
                              ⚡ Entry Zone
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-gray-500 truncate max-w-md">{signal.description}</p>
                        {currentPrice !== undefined && (
                          <div className="flex items-center gap-3 mt-1.5">
                            <span className="text-xs text-gray-600">Current:</span>
                            <span className="text-xs font-mono text-gray-300">{currentPrice.toFixed(dec)}</span>
                            <span className={`text-xs font-mono ${pips <= 15 ? "text-yellow-400" : "text-gray-600"}`}>
                              {pips}p {side} entry
                            </span>
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-5 flex-shrink-0">
                      <div className="grid grid-cols-3 gap-4 text-xs text-right">
                        <div>
                          <p className="text-gray-500 mb-1">Entry</p>
                          <p className="font-mono text-white">{signal.entry.toFixed(dec)}</p>
                        </div>
                        <div>
                          <p className="text-gray-500 mb-1">Stop Loss</p>
                          <p className="font-mono text-red-400">{signal.stopLoss.toFixed(dec)}</p>
                        </div>
                        <div>
                          <p className="text-gray-500 mb-1">TP1</p>
                          <p className="font-mono text-emerald-400">{signal.takeProfit1.toFixed(dec)}</p>
                        </div>
                      </div>
                      <div className="text-right min-w-14">
                        <p className={`text-lg font-bold ${
                          signal.confidence >= 90 ? "text-emerald-400"
                          : signal.confidence >= 80 ? "text-yellow-400"
                          : "text-orange-400"
                        }`}>{signal.confidence}%</p>
                        <p className="text-xs text-gray-500">RR {signal.rr.toFixed(1)}</p>
                      </div>
                      {signal.status === "Active" && (
                        <button onClick={() => handleCancel(signal.id)}
                          className="text-xs px-3 py-1.5 rounded border border-white/10 text-gray-400 hover:text-white hover:border-white/20 transition-colors">
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="flex items-center justify-center h-40 text-gray-500 text-sm">No signals found</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
