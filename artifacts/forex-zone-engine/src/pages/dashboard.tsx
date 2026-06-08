import { Link } from "wouter";
import { Target, Zap, BookOpen, TrendingUp } from "lucide-react";
import { useGetPairs, useGetZones, useGetSignals, useGetSessions } from "@workspace/api-client-react";

function StatCard({ label, value, sub, icon: Icon, valueClass = "" }: {
  label: string; value: string | number; sub?: string;
  icon: React.ElementType; valueClass?: string;
}) {
  return (
    <div className="bg-[#111827] border border-white/5 rounded-lg p-5 flex items-start justify-between">
      <div>
        <p className="text-xs text-gray-500 mb-1">{label}</p>
        <p className={`text-3xl font-bold ${valueClass || "text-white"}`}>{value}</p>
        {sub && <p className="text-xs text-gray-500 mt-1">{sub}</p>}
      </div>
      <div className="p-2 rounded-lg bg-white/5">
        <Icon size={20} className="text-gray-400" />
      </div>
    </div>
  );
}

const sessionDotColor: Record<string, string> = {
  London: "bg-blue-400",
  "New York": "bg-orange-400",
  Tokyo: "bg-red-400",
  Sydney: "bg-emerald-400",
};

export default function Dashboard() {
  const { data: pairs = [] } = useGetPairs({ query: { refetchInterval: 5000 } });
  const { data: zones = [] } = useGetZones();
  const { data: signals = [] } = useGetSignals();
  const { data: sessionsData } = useGetSessions();

  const activeZones = zones.length;
  const highProbZones = zones.filter(z => z.probability >= 80).length;
  const activeSignals = signals.filter(s => s.status === "Active").length;
  const topPairs = pairs.slice(0, 5);
  const recentSignals = signals.slice(0, 6);

  const sessions = sessionsData?.sessions ?? [
    { name: "London", utcRange: "8:00 - 10:00 UTC", isActive: false, pairs: ["EURUSD", "GBPUSD", "EURGBP"] },
    { name: "New York", utcRange: "13:00 - 15:00 UTC", isActive: false, pairs: ["EURUSD", "GBPUSD", "USDCAD"] },
    { name: "Tokyo", utcRange: "0:00 - 2:00 UTC", isActive: false, pairs: ["USDJPY", "AUDUSD", "NZDUSD"] },
    { name: "Sydney", utcRange: "21:00 - 23:00 UTC", isActive: false, pairs: ["AUDUSD", "NZDUSD", "AUDJPY"] },
  ];

  return (
    <div>
      <h1 className="text-xl font-semibold text-white mb-6">Dashboard</h1>

      <div className="grid grid-cols-4 gap-4 mb-6">
        <StatCard label="Active Pairs" value={pairs.length} icon={TrendingUp} />
        <StatCard label="Active Zones" value={activeZones} sub={`${highProbZones} high probability`} icon={Target} />
        <StatCard label="Active Signals" value={activeSignals} icon={Zap} />
        <StatCard label="Win Rate" value="63%" sub="8 trades" icon={BookOpen} valueClass="text-emerald-400" />
      </div>

      <div className="grid grid-cols-3 gap-4 mb-4">
        <div className="col-span-2 bg-[#111827] border border-white/5 rounded-lg p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium text-white">Top Pairs</h2>
            <Link href="/pairs">
              <span className="text-xs text-gray-500 hover:text-white cursor-pointer">View all</span>
            </Link>
          </div>
          <div>
            {topPairs.map((pair, i) => (
              <div key={pair.id} className={`flex items-center py-2.5 ${i < topPairs.length - 1 ? "border-b border-white/5" : ""}`}>
                <div className="flex-1">
                  <p className="text-sm font-medium text-white">{pair.symbol}</p>
                  <p className="text-xs text-gray-500">{pair.name}</p>
                </div>
                <div className="text-right mr-6">
                  <p className="text-sm font-mono font-semibold text-white">
                    {pair.price.toFixed(pair.symbol.includes("JPY") ? 3 : 5)}
                  </p>
                  <p className={`text-xs font-mono ${pair.change >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                    {pair.change >= 0 ? "↗+" : "↘"}{Math.abs(pair.change).toFixed(2)}%
                  </p>
                </div>
                <div className={`text-xs mr-6 w-20 ${
                  pair.trend === "Bullish" ? "text-emerald-400" : pair.trend === "Bearish" ? "text-red-400" : "text-gray-400"
                }`}>
                  {pair.trend === "Bullish" ? "↗" : pair.trend === "Bearish" ? "↘" : "→"} {pair.trend}
                </div>
                <div className="text-xs text-gray-500 w-24 text-right">
                  <span className="text-white font-mono">{pair.zoneCount}</span> zones
                  <br /><span className="text-white font-mono">{pair.signalCount}</span> signals
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#111827] border border-white/5 rounded-lg p-5">
          <div className="flex items-center gap-2 mb-4">
            <span className="text-gray-400 text-sm">⏰</span>
            <h2 className="text-sm font-medium text-white">Sessions</h2>
          </div>
          <div className="space-y-2">
            {sessions.map(session => (
              <div key={session.name} className={`rounded-lg p-3 ${session.isActive ? "bg-[#1a2235] border border-white/10" : ""}`}>
                <div className="flex items-center justify-between mb-1">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${sessionDotColor[session.name] ?? "bg-gray-400"}`} />
                    <span className="text-sm font-medium text-white">{session.name}</span>
                  </div>
                  {session.isActive && (
                    <span className="text-xs bg-white/10 text-white px-2 py-0.5 rounded">Active</span>
                  )}
                </div>
                <p className="text-xs text-gray-500 mb-2">{session.utcRange}</p>
                <div className="flex gap-1 flex-wrap">
                  {(session.pairs ?? []).map(p => (
                    <span key={p} className="text-xs bg-white/5 text-gray-400 px-1.5 py-0.5 rounded">{p}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="bg-[#111827] border border-white/5 rounded-lg p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-sm font-medium text-white">Recent Signals</h2>
          <Link href="/signals">
            <span className="text-xs text-gray-500 hover:text-white cursor-pointer">View all</span>
          </Link>
        </div>
        <div>
          {recentSignals.map((signal, i) => (
            <div key={signal.id} className={`flex items-center py-2.5 ${i < recentSignals.length - 1 ? "border-b border-white/5" : ""}`}>
              <span className={`text-xs font-bold px-2 py-0.5 rounded mr-3 ${
                signal.direction === "BUY" ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400"
              }`}>{signal.direction}</span>
              <div className="flex-1">
                <span className="text-sm font-medium text-white">{signal.symbol}</span>
                <span className="text-xs text-gray-500 ml-2">
                  Entry: {signal.entry.toFixed(signal.symbol.includes("JPY") ? 3 : 5)}
                </span>
              </div>
              <div className="text-xs text-gray-500 mr-6">
                RR: <span className="text-white font-mono">{signal.rr.toFixed(1)}</span>
              </div>
              <span className={`text-xs font-semibold ${
                signal.confidence >= 90 ? "text-emerald-400" : "text-yellow-400"
              }`}>● {signal.confidence}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
