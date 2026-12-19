import { Printer, X, FileCheck2, Download } from 'lucide-react';
import type { ReceiptData } from '../types';
import { formatBRL, formatDateTime } from '../lib/api';
import { downloadReceiptPdf } from '../lib/receiptPdf';

export function ReceiptModal({
  receipt,
  onClose,
}: {
  receipt: ReceiptData | null;
  onClose: () => void;
}) {
  if (!receipt) return null;

  const { loja, venda, itens, pagamentos, cancelamento } = receipt;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 no-print">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-5 h-5 text-orange-600" />
            <h3 className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
              Nota Fiscal / Comprovante
            </h3>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => downloadReceiptPdf(receipt)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar PDF
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Imprimir comprovante"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Fechar comprovante"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-6 max-h-[80vh] overflow-y-auto bg-amber-50/40 dark:bg-slate-950/40">
          <div className="print-area mx-auto max-w-[340px] bg-white text-slate-900 p-5 rounded-lg border border-dashed border-slate-300 font-mono text-xs space-y-3 shadow-sm">
            <div className="text-center border-b border-dashed border-slate-300 pb-3 space-y-1">
              <div className="text-sm font-bold uppercase tracking-tight">{loja}</div>
              <div className="text-[11px] font-semibold text-slate-700">
                COMPROVANTE DEMONSTRATIVO — SEM VALIDADE FISCAL
              </div>
              <div className="text-[11px] text-slate-600">
                Venda: <strong>{venda.numero_venda}</strong>
              </div>
              <div className="text-[11px] text-slate-600">{formatDateTime(venda.criado_em)}</div>
              <div className="text-[11px] text-slate-600">Vendedor: {venda.vendedor_nome}</div>
            </div>

            {venda.status === 'CANCELADA' && (
              <div className="bg-red-50 border border-red-300 text-red-800 p-2 rounded text-center font-bold">
                VENDA CANCELADA / ESTORNADA
                {cancelamento?.motivo ? ` — ${cancelamento.motivo}` : ''}
              </div>
            )}

            <div className="border-b border-dashed border-slate-300 pb-2.5 space-y-1.5">
              <div className="flex justify-between font-bold text-[11px] text-slate-600">
                <span>ITEM / QTD x UNIT</span>
                <span>TOTAL</span>
              </div>
              {itens.map((item) => (
                <div key={item.id} className="space-y-0.5">
                  <div className="font-semibold leading-tight">{item.nome_produto_snapshot}</div>
                  <div className="flex justify-between text-slate-700">
                    <span>
                      {item.quantidade}x {formatBRL(item.preco_unitario)}
                      {item.desconto_rateado > 0 ? ` (-${formatBRL(item.desconto_rateado)})` : ''}
                    </span>
                    <span className="font-semibold">{formatBRL(item.total_item)}</span>
                  </div>
                </div>
              ))}
            </div>

            <div className="border-b border-dashed border-slate-300 pb-2.5 space-y-1">
              <div className="flex justify-between">
                <span>Subtotal:</span>
                <span>{formatBRL(venda.subtotal)}</span>
              </div>
              {venda.desconto > 0 && (
                <div className="flex justify-between text-red-700">
                  <span>Desconto:</span>
                  <span>- {formatBRL(venda.desconto)}</span>
                </div>
              )}
              {venda.acrescimo > 0 && (
                <div className="flex justify-between">
                  <span>Acréscimo:</span>
                  <span>+ {formatBRL(venda.acrescimo)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-bold pt-1 border-t border-slate-200">
                <span>TOTAL:</span>
                <span>{formatBRL(venda.total_liquido)}</span>
              </div>
            </div>

            <div className="border-b border-dashed border-slate-300 pb-2.5 space-y-1">
              <div className="font-bold text-[11px] text-slate-600">PAGAMENTOS</div>
              {pagamentos.map((p) => (
                <div key={p.id} className="flex justify-between">
                  <span>
                    {p.forma}
                    {p.forma === 'DINHEIRO' && p.valor_recebido > p.valor
                      ? ` (Rec: ${formatBRL(p.valor_recebido)})`
                      : ''}
                  </span>
                  <span>{formatBRL(p.valor)}</span>
                </div>
              ))}
              {venda.troco > 0 && (
                <div className="flex justify-between font-bold pt-1">
                  <span>Troco:</span>
                  <span>{formatBRL(venda.troco)}</span>
                </div>
              )}
            </div>

            <div className="text-center text-[10px] text-slate-500 pt-1">
              Documento não fiscal emitido apenas para controle interno comercial.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
