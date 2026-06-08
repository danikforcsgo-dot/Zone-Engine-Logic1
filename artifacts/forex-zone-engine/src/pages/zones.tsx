import { useState } from "react";
import { useGetZones } from "@workspace/api-client-react";

type TypeFilter = "All" | "Supply" | "Demand";
type TFFilter = "all" | "M15" | "D1" | "H4";

export default function Zones() {
  const { data: zones = [], isLoading } = useGetZones();
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("All");
  const [tfFilter, setTFFilter] = useState<TFFilter>("M15");

  const filtered = zones.filter(z => {
    if (typeFilter !== "All" && z.type !== typeFilter) return false;
    if (tfFilter !== "all" && z.timeframe !== tfFilter) return false;
    return true;
  });

  const sorted = [...filtered].sort((a, b) => b.probability - a.probability);

  const decimals = (symbol: string) => symbol.includes("JPY") ? 3 : 5;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h1 className="text-xl font-semibold text-white">Zones</h1>
        <div className="flex items-center gap-2">
          <div className="flex gap-1">
            {(["All", "Supply", "Demand"] as TypeFilter[]).map(f => (
              <button key={f} onClick={() => setTypeFilter(f)}
                className={`px-3 py-1.5 text-xs rounded transition-colors ${
                  typeFilter === f ? "bg-white/15 text-white" : "text-gray-400 hover:text-white hover:bg-white/5"
                }`}>
                {f}
              </button>
            ))}
          </div>
          <div className="w-px h-4 bg-white/10" />
          <div className="flex gap-1">
            {(["all", "M15", "H4", "D1"] as TFFilter[]).map(f => (
              <button key={f} onClick={() => setTFFilter(f)}
                className={`px-3 py-1.5 text-xs rounded transition-colors ${
                  tfFilter === f ? "bg-white/15 text-white" : "text-gray-400 hover:text-white hover:bg-white/5"
                }`}>
                {f === "all" ? "All TF" : f}
              </button>
            ))}
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-40 text-gray-500 text-sm">Loading...</div>
      ) : (
        <div className="grid grid-cols-3 gap-4">
          {sorted.map(zone => (
            <div key={zone.id} className="bg-[#111827] border border-white/5 rounded-lg p-4">
              <div className="flex items-start justify-between mb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-semibold text-white">{zone.symbol}</p>
                    <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                      zone.timeframe === "M15"
                        ? "bg-blue-500/15 text-blue-400"
                        : zone.timeframe === "H4"
                        ? "bg-purple-500/15 text-purple-400"
                        : "bg-white/10 text-gray-300"
                    }`}>{zone.timeframe}</span>
                  </div>
                  <div className="mt-1">
                    <span className={`text-xs px-2 py-0.5 rounded font-medium ${
                      zone.type === "Demand" ? "bg-emerald-500/15 text-emerald-400" : "bg-red-500/15 text-red-400"
                    }`}>{zone.type}</span>
                  </div>
                </div>
                <div className="text-right">
                  <p className={`text-lg font-bold ${
                    zone.probability >= 90 ? "text-emerald-400" : zone.probability >= 80 ? "text-yellow-400" : "text-orange-400"
                  }`}>{zone.probability}%</p>
                  <p className="text-xs text-gray-500">probability</p>
                </div>
              </div>

              <div className="w-full bg-white/5 rounded-full h-1 mb-3">
                <div className={`h-1 rounded-full ${
                  zone.probability >= 90 ? "bg-emerald-400" : zone.probability >= 80 ? "bg-yellow-400" : "bg-orange-400"
                }`} style={{ width: `${zone.probability}%` }} />
              </div>

              <div className="grid grid-cols-2 gap-2 mb-3 text-xs">
                <div>
                  <p className="text-gray-500">High</p>
                  <p className="font-mono text-white">{zone.priceHigh.toFixed(decimals(zone.symbol))}</p>
                </div>
                <div>
                  <p className="text-gray-500">Low</p>
                  <p className="font-mono text-white">{zone.priceLow.toFixed(decimals(zone.symbol))}</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs text-gray-500 mb-2">
                <div>Str: <span className="text-white font-semibold">{zone.strength}</span></div>
                <div>Tests: <span className="text-white font-semibold">{zone.tests}</span></div>
                <div>Age: <span className="text-white font-semibold">{zone.ageDays}d</span></div>
              </div>

              <div className="text-xs text-gray-500">
                POC: <span className="font-mono text-white">{zone.poc.toFixed(decimals(zone.symbol))}</span>
                <span className="mx-2">|</span>
                HTF: <span className="text-white font-semibold">{zone.htfConfluence}</span>
              </div>
            </div>
          ))}
          {sorted.length === 0 && (
            <div className="col-span-3 flex items-center justify-center h-40 text-gray-500 text-sm">
              No zones found for {tfFilter === "all" ? "any timeframe" : tfFilter}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
