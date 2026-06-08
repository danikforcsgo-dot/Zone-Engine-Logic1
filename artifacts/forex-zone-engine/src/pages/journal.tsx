import { useState } from "react";
import { Trash2, Plus, X } from "lucide-react";
import { useGetJournal, useDeleteJournalEntry, useCreateJournalEntry } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";

const PAIRS = ["EURUSD", "GBPUSD", "USDJPY", "USDCAD", "USDCHF", "AUDUSD", "NZDUSD"];
const SUGGESTED_TAGS = ["M15", "supply-zone", "demand-zone", "bos", "choch", "fvg", "order-block", "kill-zone", "breaker-block", "liquidity-sweep", "poc", "london", "new-york", "tokyo", "sydney", "htf-confluence", "stop-loss", "news"];

export default function Journal() {
  const queryClient = useQueryClient();
  const { data, isLoading } = useGetJournal();
  const { mutate: deleteEntry } = useDeleteJournalEntry();
  const { mutate: createEntry } = useCreateJournalEntry();
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    symbol: "EURUSD", direction: "Sell" as "Buy" | "Sell",
    session: "London", outcome: "WIN" as "WIN" | "LOSS",
    entry: "", exit: "", rrActual: "", rrPlanned: "", pips: "", notes: "", tags: "M15",
  });

  const stats = data?.stats;
  const sessionPerf = data?.sessionPerformance ?? [];
  const entries = data?.entries ?? [];

  const handleDelete = (id: string) => {
    deleteEntry({ id }, { onSuccess: () => queryClient.invalidateQueries({ queryKey: ["/api/journal"] }) });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    createEntry({
      data: {
        symbol: form.symbol, direction: form.direction, session: form.session,
        outcome: form.outcome, entry: parseFloat(form.entry), exit: parseFloat(form.exit),
        rrActual: parseFloat(form.rrActual), rrPlanned: parseFloat(form.rrPlanned),
        pips: parseFloat(form.pips), notes: form.notes,
        tags: form.tags.split(",").map(t => t.trim()).filter(Boolean),
      }
    }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/journal"] });
        setShowForm(false);
        setForm(f => ({ ...f, entry: "", exit: "", rrActual: "", rrPlanned: "", pips: "", notes: "", tags: "M15" }));
      }
    });
  };

  const addTag = (tag: string) => {
    const current = form.tags.split(",").map(t => t.trim()).filter(Boolean);
    if (!current.includes(tag)) {
      setForm(f => ({ ...f, tags: [...current, tag].join(", ") }));
    }
  };

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-semibold text-white">Journal</h1>
          <span className="text-xs px-2 py-0.5 rounded border border-blue-500/40 text-blue-400 font-medium">M15</span>
        </div>
        <button onClick={() => setShowForm(true)}
          className="flex items-center gap-2 text-xs px-3 py-2 rounded border border-white/15 text-white hover:bg-white/5 transition-colors">
          <Plus size={13} /> New Entry
        </button>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center h-40 text-gray-500 text-sm">Loading...</div>
      ) : (
        <>
          <div className="grid grid-cols-6 gap-3 mb-5">
            {[
              { label: "Win Rate", value: `${stats?.winRate ?? 0}%`, cls: "text-emerald-400" },
              { label: "Trades", value: stats?.trades ?? 0, cls: "text-white" },
              { label: "Wins", value: stats?.wins ?? 0, cls: "text-emerald-400" },
              { label: "Losses", value: stats?.losses ?? 0, cls: "text-red-400" },
              { label: "Total P&L", value: `${stats?.totalPips ?? 0} pips`, cls: "text-white" },
              { label: "Avg RR", value: stats?.avgRR ?? 0, cls: "text-white" },
            ].map(item => (
              <div key={item.label} className="bg-[#111827] border border-white/5 rounded-lg p-4 text-center">
                <p className={`text-xl font-bold ${item.cls}`}>{item.value}</p>
                <p className="text-xs text-gray-500 mt-1">{item.label}</p>
              </div>
            ))}
          </div>

          <div className="bg-[#111827] border border-white/5 rounded-lg p-5 mb-4">
            <h2 className="text-sm font-medium text-white mb-3">M15 Performance by Session</h2>
            <div className="grid grid-cols-4 gap-3">
              {sessionPerf.map(s => (
                <div key={s.session} className="bg-white/3 rounded-lg p-3 text-center">
                  <p className="text-xs text-gray-400 mb-1 font-medium">{s.session}</p>
                  <p className={`text-lg font-bold ${s.winRate >= 50 ? "text-emerald-400" : "text-red-400"}`}>
                    {s.winRate}%
                  </p>
                  <p className="text-xs text-gray-500">{s.wins}W / {s.losses}L</p>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#111827] border border-white/5 rounded-lg overflow-hidden">
            {entries.map((entry, i) => {
              const dec = entry.symbol.includes("JPY") ? 3 : 5;
              return (
                <div key={entry.id} className={`p-5 ${i < entries.length - 1 ? "border-b border-white/5" : ""}`}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-3">
                      <span className={`text-xs font-bold px-2 py-1 rounded flex-shrink-0 ${
                        entry.outcome === "WIN" ? "bg-emerald-500/20 text-emerald-400" : "bg-red-500/20 text-red-400"
                      }`}>{entry.outcome}</span>
                      <div>
                        <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                          <p className="text-sm font-semibold text-white">{entry.symbol}</p>
                          <span className="text-xs text-gray-500">{entry.direction} · {entry.session}</span>
                        </div>
                        <p className="text-xs text-gray-400 mt-1.5 max-w-lg">{entry.notes}</p>
                        <div className="flex gap-1 mt-2 flex-wrap">
                          {entry.tags.map(tag => (
                            <span key={tag} className={`text-xs px-2 py-0.5 rounded ${
                              tag === "M15"
                                ? "bg-blue-500/15 text-blue-400 border border-blue-500/30"
                                : "bg-white/5 text-gray-400"
                            }`}>{tag}</span>
                          ))}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-6 flex-shrink-0">
                      <div className="grid grid-cols-3 gap-4 text-xs">
                        <div>
                          <p className="text-gray-500 mb-1">Entry</p>
                          <p className="font-mono text-white">{entry.entry.toFixed(dec)}</p>
                        </div>
                        <div>
                          <p className="text-gray-500 mb-1">Exit</p>
                          <p className="font-mono text-white">{entry.exit.toFixed(dec)}</p>
                        </div>
                        <div>
                          <p className="text-gray-500 mb-1">RR</p>
                          <p className="font-mono text-white">{entry.rrActual.toFixed(2)} / {entry.rrPlanned.toFixed(2)}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className={`text-lg font-bold font-mono ${entry.pips >= 0 ? "text-emerald-400" : "text-red-400"}`}>
                          {entry.pips >= 0 ? "↗+" : "↘"}{entry.pips}
                        </p>
                        <p className="text-xs text-gray-500">pips</p>
                      </div>
                      <button onClick={() => handleDelete(entry.id)}
                        className="text-gray-600 hover:text-red-400 transition-colors p-1">
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {showForm && (
        <div className="fixed inset-0 bg-black/60 flex items-center justify-center z-50 p-4">
          <div className="bg-[#111827] border border-white/10 rounded-xl p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-white">New Journal Entry</h2>
                <span className="text-xs px-2 py-0.5 rounded border border-blue-500/40 text-blue-400">M15</span>
              </div>
              <button onClick={() => setShowForm(false)} className="text-gray-500 hover:text-white"><X size={16} /></button>
            </div>
            <form onSubmit={handleSubmit} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Symbol</label>
                  <select value={form.symbol} onChange={e => setForm(f => ({ ...f, symbol: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white">
                    {PAIRS.map(p => <option key={p}>{p}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Direction</label>
                  <select value={form.direction} onChange={e => setForm(f => ({ ...f, direction: e.target.value as "Buy" | "Sell" }))}
                    className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white">
                    <option>Buy</option><option>Sell</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Session</label>
                  <select value={form.session} onChange={e => setForm(f => ({ ...f, session: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white">
                    <option>London</option><option>New York</option><option>Tokyo</option><option>Sydney</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Outcome</label>
                  <select value={form.outcome} onChange={e => setForm(f => ({ ...f, outcome: e.target.value as "WIN" | "LOSS" }))}
                    className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white">
                    <option>WIN</option><option>LOSS</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Entry</label>
                  <input type="number" step="0.00001" value={form.entry}
                    onChange={e => setForm(f => ({ ...f, entry: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white font-mono" />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Exit</label>
                  <input type="number" step="0.00001" value={form.exit}
                    onChange={e => setForm(f => ({ ...f, exit: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white font-mono" />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">Pips</label>
                  <input type="number" value={form.pips}
                    onChange={e => setForm(f => ({ ...f, pips: e.target.value }))}
                    className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white" />
                </div>
                <div>
                  <label className="text-xs text-gray-500 mb-1 block">RR Actual / Planned</label>
                  <div className="flex gap-2">
                    <input type="number" step="0.01" placeholder="Actual" value={form.rrActual}
                      onChange={e => setForm(f => ({ ...f, rrActual: e.target.value }))}
                      className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white" />
                    <input type="number" step="0.01" placeholder="Planned" value={form.rrPlanned}
                      onChange={e => setForm(f => ({ ...f, rrPlanned: e.target.value }))}
                      className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white" />
                  </div>
                </div>
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Notes</label>
                <textarea value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white h-20 resize-none" />
              </div>
              <div>
                <label className="text-xs text-gray-500 mb-1 block">Tags</label>
                <input value={form.tags} onChange={e => setForm(f => ({ ...f, tags: e.target.value }))}
                  placeholder="M15, supply-zone, london…"
                  className="w-full bg-white/5 border border-white/10 rounded px-3 py-2 text-sm text-white mb-2" />
                <div className="flex flex-wrap gap-1">
                  {SUGGESTED_TAGS.map(tag => (
                    <button key={tag} type="button" onClick={() => addTag(tag)}
                      className={`text-xs px-2 py-0.5 rounded transition-colors ${
                        tag === "M15"
                          ? "bg-blue-500/20 text-blue-400 border border-blue-500/30 hover:bg-blue-500/30"
                          : "bg-white/5 text-gray-400 hover:bg-white/10 hover:text-white"
                      }`}>
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex gap-2 pt-2">
                <button type="submit"
                  className="flex-1 bg-white/10 hover:bg-white/15 text-white text-sm py-2 rounded transition-colors">
                  Add Entry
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
