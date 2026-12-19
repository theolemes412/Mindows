interface BarDatum {
  label: string;
  value: number;
  sublabel?: string;
}

export function MiniBarChart({
  data,
  colorClass = 'bg-blue-600 dark:bg-blue-500',
  formatValue = (v) => String(v),
  emptyText = 'Sem dados suficientes para exibir o gráfico.',
}: {
  data: BarDatum[];
  colorClass?: string;
  formatValue?: (v: number) => string;
  emptyText?: string;
}) {
  if (!data || data.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        {emptyText}
      </div>
    );
  }

  const max = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="space-y-3">
      {data.map((d, idx) => {
        const pct = Math.max(4, Math.round((d.value / max) * 100));
        return (
          <div key={`${d.label}-${idx}`} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                {d.label}
                {d.sublabel ? (
                  <span className="text-slate-400 dark:text-slate-500 font-normal"> · {d.sublabel}</span>
                ) : null}
              </span>
              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums shrink-0">
                {formatValue(d.value)}
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${colorClass}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
