import { useRef, useState } from 'react';
import {
  Upload,
  Download,
  X,
  FileSpreadsheet,
  CheckCircle2,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import { apiFetch, formatBRL } from '../lib/api';
import {
  downloadProductCsvTemplate,
  parseProductsCsv,
  type ParsedCsvProductRow,
} from '../lib/csv';
import type { Produto } from '../types';

interface ImportResult {
  criados: number;
  ignorados: Array<{ linha: number; codigo_qr: string; motivo: string }>;
  erros: Array<{ linha: number; codigo_qr: string; motivo: string }>;
}

export function CsvImportModal({
  produtosExistentes,
  onClose,
  onImported,
  notify,
}: {
  produtosExistentes: Produto[];
  onClose: () => void;
  onImported: () => Promise<void>;
  notify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState<ParsedCsvProductRow[]>([]);
  const [parseError, setParseError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);

  const existingQrCodes = new Set(
    produtosExistentes.flatMap((p) => [p.codigo_qr, p.codigo_interno])
  );

  async function processFile(file: File) {
    setParseError('');
    setResult(null);
    setRows([]);

    if (file.size > 2 * 1024 * 1024) {
      setParseError('O arquivo excede o tamanho máximo de 2 MB.');
      return;
    }

    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.txt')) {
      setParseError('Selecione um arquivo .csv válido.');
      return;
    }

    setFileName(file.name);
    try {
      const text = await file.text();
      const parsed = parseProductsCsv(text, existingQrCodes);
      if (parsed.error) {
        setParseError(parsed.error);
        return;
      }
      setRows(parsed.rows);
    } catch {
      setParseError('Não foi possível ler o arquivo selecionado.');
    }
  }

  const readyRows = rows.filter((r) => r.erros.length === 0 && !r.duplicado);
  const duplicateRows = rows.filter((r) => r.erros.length === 0 && r.duplicado);
  const invalidRows = rows.filter((r) => r.erros.length > 0);

  async function handleConfirmImport() {
    if (readyRows.length === 0) return;
    setSubmitting(true);
    try {
      const payload = {
        produtos: readyRows.map((r) => ({
          linha: r.linha,
          codigo_qr: r.codigo_qr,
          nome: r.nome,
          categoria: r.categoria,
          fabricante: r.fabricante,
          descricao: r.descricao,
          preco_compra: r.preco_compra,
          preco_venda: r.preco_venda,
          estoque_atual: r.estoque_atual,
          estoque_minimo: r.estoque_minimo,
        })),
      };

      const res = await apiFetch<ImportResult>('/api/produtos/importar-csv', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setResult(res);
      notify(
        res.criados > 0 ? 'success' : 'info',
        `${res.criados} produto(s) importado(s) com sucesso.`
      );
      await onImported();
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
      <div className="w-full max-w-4xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-8">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-blue-600 dark:text-blue-400" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Importar Produtos via CSV
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Envie uma planilha CSV com códigos QR e informações para cadastrar vários produtos de uma vez.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Fechar importação CSV"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[80vh] overflow-y-auto">
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
            <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Colunas aceitas (separadas por ponto e vírgula ou vírgula):
              </div>
              <div className="font-mono text-[11px]">
                codigo_qr*, nome*, preco_venda*, categoria, fabricante, descricao, preco_compra, estoque_atual, estoque_minimo
              </div>
            </div>
            <button
              type="button"
              onClick={downloadProductCsvTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              Baixar modelo CSV
            </button>
          </div>

          {!result && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) processFile(file);
              }}
              onClick={() => inputRef.current?.click()}
              className={`border-2 border-dashed rounded-2xl p-8 text-center cursor-pointer transition-colors ${
                dragging
                  ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/30'
                  : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 hover:bg-slate-50/60 dark:hover:bg-slate-800/40'
              }`}
            >
              <input
                ref={inputRef}
                type="file"
                accept=".csv,.txt,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processFile(file);
                  e.target.value = '';
                }}
              />
              <Upload className="w-8 h-8 text-blue-600 dark:text-blue-400 mx-auto mb-2" />
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {fileName ? `Arquivo selecionado: ${fileName}` : 'Clique ou arraste seu arquivo CSV aqui'}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Suporta arquivos UTF-8 do Excel ou Google Planilhas (até 2 MB / 1.000 produtos)
              </div>
            </div>
          )}

          {parseError && (
            <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300 flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{parseError}</span>
            </div>
          )}

          {rows.length > 0 && !result && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
                  <div className="text-emerald-700 dark:text-emerald-400 font-semibold">
                    Prontos para importar
                  </div>
                  <div className="text-xl font-bold font-mono text-emerald-800 dark:text-emerald-300">
                    {readyRows.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900">
                  <div className="text-amber-700 dark:text-amber-400 font-semibold">
                    Já cadastrados (serão ignorados)
                  </div>
                  <div className="text-xl font-bold font-mono text-amber-800 dark:text-amber-300">
                    {duplicateRows.length}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900">
                  <div className="text-red-700 dark:text-red-400 font-semibold">
                    Linhas com erro
                  </div>
                  <div className="text-xl font-bold font-mono text-red-800 dark:text-red-300">
                    {invalidRows.length}
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="overflow-x-auto max-h-72">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-slate-800/70 sticky top-0 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-3 py-2">Linha</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2">Código QR</th>
                        <th className="px-3 py-2">Nome</th>
                        <th className="px-3 py-2">Categoria</th>
                        <th className="px-3 py-2 text-right">Venda</th>
                        <th className="px-3 py-2 text-right">Estoque</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {rows.map((r) => (
                        <tr key={`${r.linha}-${r.codigo_qr}`}>
                          <td className="px-3 py-2 font-mono text-slate-500">{r.linha}</td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {r.erros.length > 0 ? (
                              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                                <XCircle className="w-3.5 h-3.5" />
                                {r.erros.join(', ')}
                              </span>
                            ) : r.duplicado ? (
                              <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Já existe
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Pronto
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 font-mono">{r.codigo_qr || '—'}</td>
                          <td className="px-3 py-2 font-medium">{r.nome || '—'}</td>
                          <td className="px-3 py-2 text-slate-500">{r.categoria || '—'}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {r.preco_venda > 0 ? formatBRL(r.preco_venda) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {r.estoque_atual}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {result && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                    Importação concluída: {result.criados} produto(s) cadastrado(s)
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    Ignorados: {result.ignorados.length} · Erros: {result.erros.length}
                  </div>
                </div>
              </div>

              {(result.ignorados.length > 0 || result.erros.length > 0) && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs max-h-48 overflow-y-auto">
                  {result.ignorados.map((item, idx) => (
                    <div key={`ign-${idx}`} className="text-amber-700 dark:text-amber-400">
                      Linha {item.linha} ({item.codigo_qr}): {item.motivo}
                    </div>
                  ))}
                  {result.erros.map((item, idx) => (
                    <div key={`err-${idx}`} className="text-red-600 dark:text-red-400">
                      Linha {item.linha} ({item.codigo_qr || 'sem código'}): {item.motivo}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900">
          {result ? (
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
            >
              Concluir
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={submitting || readyRows.length === 0}
                onClick={handleConfirmImport}
                className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold"
              >
                {submitting
                  ? 'Importando...'
                  : `Importar ${readyRows.length} produto${readyRows.length === 1 ? '' : 's'}`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
