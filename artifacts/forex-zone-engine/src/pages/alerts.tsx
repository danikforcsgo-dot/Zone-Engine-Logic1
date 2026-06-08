import { useState } from "react";
import { Bell, Trash2, Plus, X, Zap } from "lucide-react";
import { useGetAlerts, useUpdateAlert, useDeleteAlert, useCreateAlert } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

type AlertType = "zone entry" | "price reach" | "bias change" | "signal trigger";

const typeColor: Record<AlertType, string> = {
  "zone entry": "bg-emerald-500/20 text-emerald-400",
  "price reach": "bg-blue-500/20 text-blue-400",
  "bias change": "bg-purple-500/20 text-purple-400",
  "signal trigger": "bg-orange-500/20 text-orange-400",
};

function pipsDistance(current: number, target: number, isJpy: boolean): number {
  return Math.round(Math.abs(target - current) * (isJpy ? 100 : 10000));
}

function proximityClass(pips: number): string {
  if (pips <= 10) return "text-yellow-400";
  if (pips <= 30) return "text-blue-400";
  return "text-gray-500";
}

export default function Alerts() {
  const queryClient = useQueryClient();
  const { data: alerts = [], isLoading } = useGetAlerts({
    query: { refetchInterval: 5000 },
  });
  const { mutate: updateAlert } = useUpdateAlert();
  const { mutate: deleteAlert } = useDeleteAlert();
  const { mutate: createAlert } = useCreateAlert();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    symbol: "EURUSD", type: "zone entry" as AlertType, price: "", description: "",
  });

  const handleToggle = (id: string, active: boolean) => {
    updateAlert({ id, data: { active: !active } }, {
      onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/alerts"] }),
    });
  };

  const handleDelete = (id: string) => {
    deleteAlert({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/alerts"] }) });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createAlert({
      data: { symbol: form.symbol, type: form.type, price: parseFloat(form.price), description: form.description }
    }, { onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["/api/alerts"] }); setShowForm(false); } });
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold text-white">Alerts</h1>
          <span className="text-xs px-2 py-0.5 rounded border border-blue-500/40 text-blue-400 font-medium">M15</span>
        </div>
        <button onClick={() => setShowForm(true)}
          className="flex items-center gap-2 text-xs px-3 py-2 rounded border border-white/15 text-white hover:bg-white/5 transition-colors">
          <Plus size={13} /> New Alert
        </button>
      </div>

      <div className="bg-[#111827] border border-white/5 rounded-lg overflow-hidden">
        {isLoading ? (
          <div className="flex items-center justify-center h-40 text-gray-500 text-sm">Loading...</div>
        ) : (
          <div>
            {alerts.map((alert, i) => {
              const current: number | undefined = (alert as any).currentPrice;
              const isJpy = alert.symbol.includes("JPY");
              const dec = isJpy ? 3 : 5;
              const pips = current !== undefined ? pipsDistance(current, alert.price, isJpy) : null;
              const isTriggered = pips !== null && pips <= 10;

              return (
                <div key={alert.id}
                  className={`flex items-start px-5 py-4 gap-4 ${i < alerts.length - 1 ? "border-b border-white/5" : ""} ${
                    isTriggered && alert.active ? "bg-yellow-500/5" : ""
                  }`}>
                  <div className="mt-0.5 flex-shrink-0">
                    {isTriggered && alert.active
                      ? <Zap size={14} className="text-yellow-400 animate-pulse" />
                      : <Bell size={14} className="text-gray-500" />
                    }
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span className="text-sm font-semibold text-white">{alert.symbol}</span>
                      <span className={`text-xs px-2 py-0.5 rounded font-medium ${typeColor[alert.type as AlertType] ?? "bg-white/10 text-gray-300"}`}>
                        {alert.type}
                      </span>
                      <span className="text-xs text-gray-500 font-mono">
                        @ {alert.price.toFixed(dec)}
                      </span>
                      {isTriggered && alert.active && (
                        <span className="text-xs bg-yellow-500/20 text-yellow-400 px-2 py-0.5 rounded font-medium">
                          ⚡ Near Level
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-gray-400 mb-1">{alert.description}</p>
                    {current !== undefined && (
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-gray-600">Current:</span>
                        <span className="text-xs font-mono text-gray-300">{current.toFixed(dec)}</span>
                        {pips !== null && (
                          <span className={`text-xs font-mono ${proximityClass(pips)}`}>
                            {pips}p away
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-3 flex-shrink-0 mt-0.5">
                    <span className="text-xs text-gray-500">Active</span>
                    <button onClick={() => handleToggle(alert.id, alert.active)}
                      className={`relative w-9 h-5 rounded-full transition-colors ${alert.active ? "bg-emerald-500" : "bg-white/10"}`}>
                      <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
                        alert.active ? "translate-x-4" : "translate-x-0.5"
                      }`} />
                    </button>
                    <button onClick={() => handleDelete(alert.id)}
                      className="text-gray-600 hover:text-red-400 transition-colors p-1">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              );
            })}
            {alerts.length === 0 && (
              <div className="flex items-center justify-center h-40 text-gray-500 text-sm">No alerts configured</div>
            )}
          </div>
        )}
      </div>

      {showForm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-[#111827] border border-white/10 rounded-xl p-6 w-full max-w-md">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white">New Alert</h2>
                <span className="text-xs px-2 py-0.5 rounded border border-blue-500/40 text-blue-400">M15</span>
              </div>
              <button onClick={() => setShowForm(false)} className="text-gray-500 hover:text-white"><X size={16} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Symbol</label>
                <select value={form.symbol} onChange={e => setForm(f => ({ ...f, symbol: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white">
                  {["EURUSD","GBPUSD","USDJPY","USDCAD","USDCHF","AUDUSD","NZDUSD"].map(s => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Alert Type</label>
                <select value={form.type} onChange={e => setForm(f => ({ ...f, type: e.target.value as AlertType }))}
                  className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white">
                  <option value="zone entry">Zone Entry</option>
                  <option value="price reach">Price Reach</option>
                  <option value="bias change">Bias Change</option>
                  <option value="signal trigger">Signal Trigger</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Price Level</label>
                <input type="number" step="0.00001" value={form.price}
                  onChange={e => setForm(f => ({ ...f, price: e.target.value }))}
                  placeholder="e.g. 1.15400"
                  className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white font-mono" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Description</label>
                <textarea value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white h-20 resize-none" />
              </div>
              <div className="flex gap-2 pt-1">
                <button type="submit"
                  className="flex-1 bg-white/10 hover:bg-white/15 text-white text-sm py-2 rounded transition-colors">
                  Create Alert
                </button>
                <button type="button" onClick={() => setShowForm(false)}
                  className="px-4 text-gray-400 hover:text-white text-sm transition-colors">
                  Cancel
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
