import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer, X, QrCode } from 'lucide-react';
import type { Produto } from '../types';
import { formatBRL } from '../lib/api';

export function QrPrintSheetModal({
  produtos,
  onClose,
}: {
  produtos: Produto[];
  onClose: () => void;
}) {
  const [qrMap, setQrMap] = useState<Record<number, string>>({});

  useEffect(() => {
    let active = true;
    async function gen() {
      const next: Record<number, string> = {};
      for (const p of produtos) {
        try {
          next[p.id] = await QRCode.toDataURL(p.codigo_qr, { width: 160, margin: 1 });
        } catch {
          // ignore
        }
      }
      if (active) setQrMap(next);
    }
    gen();
    return () => {
      active = false;
    };
  }, [produtos]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 no-print">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-blue-600" />
            <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
              Etiquetas QR Code dos Produtos Cadastrados
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
            >
              <Printer className="w-3.5 h-3.5" /> Imprimir Etiquetas
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 max-h-[78vh] overflow-y-auto">
          <div className="print-area grid grid-cols-2 sm:grid-cols-3 gap-4">
            {produtos.map((p) => (
              <div
                key={p.id}
                className="border border-slate-200 dark:border-slate-700 rounded-xl p-3 flex flex-col items-center text-center bg-white text-slate-900"
              >
                {qrMap[p.id] ? (
                  <img src={qrMap[p.id]} alt={`QR Code ${p.codigo_qr}`} className="w-28 h-28" />
                ) : (
                  <div className="w-28 h-28 bg-slate-100 rounded" />
                )}
                <div className="text-xs font-bold mt-2 line-clamp-1">{p.nome}</div>
                <div className="text-[11px] font-mono text-slate-600 mt-0.5">{p.codigo_qr}</div>
                <div className="text-xs font-bold text-blue-700 mt-1 tabular-nums">
                  {formatBRL(p.preco_venda)}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
