import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingCart,
  QrCode,
  Banknote,
  Smartphone,
  CreditCard,
  MoreHorizontal,
  Plus,
  Minus,
  Trash2,
  Check,
  Receipt,
  Lock,
  Unlock,
  ArrowUpDown,
  History,
  Info,
  X,
  Search,
  Split,
  Download,
} from 'lucide-react';
import { apiFetch, formatBRL, formatDateTime, playBeep } from '../lib/api';
import { downloadReceiptPdf } from '../lib/receiptPdf';
import type { AuthUser, Caixa, Produto, ReceiptData, Venda } from '../types';
import { QrScanner } from '../components/QrScanner';
import { ReceiptModal } from '../components/ReceiptModal';

type PdvTab = 'pdv' | 'caixa' | 'historico';
type PayMethod = 'DINHEIRO' | 'PIX' | 'CARTAO' | 'OUTROS';

interface CartItem {
  lineId: string;
  produto: Produto;
  quantidade: number;
}

interface SplitPaymentLine {
  id: string;
  forma: PayMethod;
  valor: number;
  valor_recebido: number;
}

export function PdvPlatform({
  user,
  notify,
}: {
  user: AuthUser;
  notify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAdminOnly = user.papel === 'ADMIN' && !user.vendedor_id;
  const [tab, setTab] = useState<PdvTab>(isAdminOnly ? 'historico' : 'pdv');

  const [caixaAtivo, setCaixaAtivo] = useState<Caixa | null>(null);
  const [loadingCaixa, setLoadingCaixa] = useState(true);
  const [caixasList, setCaixasList] = useState<Caixa[]>([]);
  const [vendasList, setVendasList] = useState<Venda[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);

  // Abertura de caixa
  const [valorInicial, setValorInicial] = useState('100.00');
  const [openingCaixa, setOpeningCaixa] = useState(false);

  // PDV Scanner & Cart
  const [showScanner, setShowScanner] = useState(true);
  const [searchProd, setSearchProd] = useState('');
  const [cart, setCart] = useState<CartItem[]>([]);
  const [descontoInput, setDescontoInput] = useState('0');
  const [acrescimoInput, setAcrescimoInput] = useState('0');

  // Payment
  const [splitMode, setSplitMode] = useState(false);
  const [payMethod, setPayMethod] = useState<PayMethod>('DINHEIRO');
  const [valorRecebidoInput, setValorRecebidoInput] = useState('');
  const [splitLines, setSplitLines] = useState<SplitPaymentLine[]>([]);
  const [splitForma, setSplitForma] = useState<PayMethod>('DINHEIRO');
  const [splitValor, setSplitValor] = useState('');
  const [splitRecebido, setSplitRecebido] = useState('');

  const [submittingSale, setSubmittingSale] = useState(false);
  const idempotencyKeyRef = useRef<string>(crypto.randomUUID());

  // Product info modal
  const [infoProduto, setInfoProduto] = useState<Produto | null>(null);

  // Receipt modal
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);

  // Suprimento / Sangria
  const [movTipo, setMovTipo] = useState<'ENTRADA_MANUAL' | 'RETIRADA'>('ENTRADA_MANUAL');
  const [movValor, setMovValor] = useState('');
  const [movDesc, setMovDesc] = useState('');

  // Fechamento
  const [valorContado, setValorContado] = useState('');
  const [justificativa, setJustificativa] = useState('');
  const [closingCaixa, setClosingCaixa] = useState(false);

  // Inspect Caixa Details Modal (for Admin or Seller)
  const [caixaDetail, setCaixaDetail] = useState<any>(null);

  async function loadBase() {
    setLoadingCaixa(true);
    try {
      const [ativoRes, prodsRes, caixasRes, vendasRes] = await Promise.all([
        apiFetch<{ caixa: Caixa | null }>('/api/caixas/ativo'),
        apiFetch<Produto[]>('/api/produtos?somente_ativos=1'),
        apiFetch<Caixa[]>('/api/caixas'),
        apiFetch<Venda[]>('/api/vendas'),
      ]);
      setCaixaAtivo(ativoRes.caixa);
      setProdutos(prodsRes);
      setCaixasList(caixasRes);
      setVendasList(vendasRes);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setLoadingCaixa(false);
    }
  }

  useEffect(() => {
    loadBase();
  }, []);

  const subtotal = useMemo(
    () =>
      Math.round(
        cart.reduce((acc, item) => acc + Number(item.produto.preco_venda) * item.quantidade, 0) * 100
      ) / 100,
    [cart]
  );

  const desconto = Math.max(0, Math.round(Number(descontoInput || 0) * 100) / 100);
  const acrescimo = Math.max(0, Math.round(Number(acrescimoInput || 0) * 100) / 100);
  const totalLiquido = Math.max(0, Math.round((subtotal - desconto + acrescimo) * 100) / 100);
  const totalItens = cart.reduce((acc, i) => acc + i.quantidade, 0);

  const trocoCalculado = useMemo(() => {
    if (!splitMode) {
      if (payMethod !== 'DINHEIRO') return 0;
      const rec = Number(valorRecebidoInput || 0);
      if (rec <= totalLiquido) return 0;
      return Math.round((rec - totalLiquido) * 100) / 100;
    }
    return splitLines.reduce((acc, l) => {
      if (l.forma === 'DINHEIRO' && l.valor_recebido > l.valor) {
        return Math.round((acc + (l.valor_recebido - l.valor)) * 100) / 100;
      }
      return acc;
    }, 0);
  }, [splitMode, payMethod, valorRecebidoInput, totalLiquido, splitLines]);

  const splitSoma = useMemo(
    () => Math.round(splitLines.reduce((acc, l) => acc + l.valor, 0) * 100) / 100,
    [splitLines]
  );
  const splitRestante = Math.max(0, Math.round((totalLiquido - splitSoma) * 100) / 100);

  function addProductToCart(prod: Produto) {
    if (prod.status !== 'ATIVO') {
      playBeep('error');
      notify('error', `O produto "${prod.nome}" está inativo.`);
      return;
    }
    if (prod.estoque_atual <= 0) {
      playBeep('error');
      notify('error', `Produto "${prod.nome}" sem estoque disponível.`);
      return;
    }

    setCart((prev) => {
      const totalAlreadyInCart = prev.reduce(
        (acc, item) => (item.produto.id === prod.id ? acc + item.quantidade : acc),
        0
      );
      if (totalAlreadyInCart + 1 > prod.estoque_atual) {
        playBeep('error');
        notify(
          'error',
          `Estoque máximo atingido para "${prod.nome}" (${prod.estoque_atual} un disponíveis).`
        );
        return prev;
      }
      return [...prev, { lineId: crypto.randomUUID(), produto: prod, quantidade: 1 }];
    });
  }

  async function handleQrScan(code: string) {
    try {
      const prod = await apiFetch<Produto>(`/api/produtos/by-qr/${encodeURIComponent(code)}`);
      addProductToCart(prod);
    } catch (err: any) {
      playBeep('error');
      notify('error', err.message);
    }
  }

  function updateCartQty(lineId: string, delta: number) {
    setCart((prev) => {
      const target = prev.find((i) => i.lineId === lineId);
      if (!target) return prev;
      const nextQty = target.quantidade + delta;
      if (nextQty <= 0) {
        return prev.filter((i) => i.lineId !== lineId);
      }
      if (delta > 0) {
        const totalForProduct = prev.reduce(
          (acc, i) => (i.produto.id === target.produto.id ? acc + i.quantidade : acc),
          0
        );
        if (totalForProduct + delta > target.produto.estoque_atual) {
          notify('error', `Estoque disponível: ${target.produto.estoque_atual} unidades.`);
          return prev;
        }
      }
      return prev.map((i) => (i.lineId === lineId ? { ...i, quantidade: nextQty } : i));
    });
  }

  function clearCart() {
    setCart([]);
    setDescontoInput('0');
    setAcrescimoInput('0');
    setValorRecebidoInput('');
    setSplitLines([]);
    idempotencyKeyRef.current = crypto.randomUUID();
  }

  function addSplitLine() {
    const val = Math.round(Number(splitValor || splitRestante) * 100) / 100;
    if (Number.isNaN(val) || val <= 0) {
      notify('error', 'Informe um valor positivo para a parcela.');
      return;
    }
    if (val > splitRestante + 0.01) {
      notify('error', 'O valor excede o saldo restante da venda.');
      return;
    }
    const rec =
      splitForma === 'DINHEIRO'
        ? Math.round(Number(splitRecebido || val) * 100) / 100
        : val;
    if (splitForma === 'DINHEIRO' && rec < val) {
      notify('error', 'Valor recebido em dinheiro insuficiente para esta parcela.');
      return;
    }

    setSplitLines((prev) => [
      ...prev,
      { id: crypto.randomUUID(), forma: splitForma, valor: val, valor_recebido: rec },
    ]);
    setSplitValor('');
    setSplitRecebido('');
  }

  const handleFinalizeSale = useCallback(async () => {
    if (submittingSale) return;
    if (!caixaAtivo) {
      notify('error', 'Abra o caixa antes de finalizar uma venda.');
      return;
    }
    if (cart.length === 0) {
      notify('error', 'Adicione ao menos um produto ao carrinho.');
      return;
    }
    if (totalLiquido <= 0) {
      notify('error', 'Total da venda inválido.');
      return;
    }

    let pagamentosPayload: Array<{ forma: PayMethod; valor: number; valor_recebido?: number }> = [];

    if (!splitMode) {
      if (payMethod === 'DINHEIRO') {
        const rec = Number(valorRecebidoInput || 0);
        if (Number.isNaN(rec) || rec < totalLiquido) {
          notify('error', 'Informe um valor recebido em dinheiro igual ou superior ao total.');
          return;
        }
        pagamentosPayload = [{ forma: 'DINHEIRO', valor: totalLiquido, valor_recebido: rec }];
      } else {
        pagamentosPayload = [{ forma: payMethod, valor: totalLiquido, valor_recebido: totalLiquido }];
      }
    } else {
      if (Math.abs(splitSoma - totalLiquido) > 0.01) {
        notify(
          'error',
          `Falta lançar ${formatBRL(splitRestante)} no pagamento dividido.`
        );
        return;
      }
      pagamentosPayload = splitLines.map((l) => ({
        forma: l.forma,
        valor: l.valor,
        valor_recebido: l.valor_recebido,
      }));
    }

    setSubmittingSale(true);
    try {
      const receiptRes = await apiFetch<ReceiptData>('/api/vendas', {
        method: 'POST',
        body: JSON.stringify({
          itens: cart.map((c) => ({ produto_id: c.produto.id, quantidade: c.quantidade })),
          desconto,
          acrescimo,
          pagamentos: pagamentosPayload,
          idempotency_key: idempotencyKeyRef.current,
        }),
      });

      playBeep('success');
      notify('success', `Venda ${receiptRes.venda.numero_venda} finalizada com sucesso!`);
      setReceipt(receiptRes);
      clearCart();
      await loadBase();
    } catch (err: any) {
      playBeep('error');
      notify('error', err.message);
    } finally {
      setSubmittingSale(false);
    }
  }, [
    submittingSale,
    caixaAtivo,
    cart,
    totalLiquido,
    splitMode,
    payMethod,
    valorRecebidoInput,
    splitSoma,
    splitRestante,
    splitLines,
    desconto,
    acrescimo,
    notify,
  ]);

  // Keyboard shortcut F10 to finalize sale
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'F10' && tab === 'pdv' && caixaAtivo) {
        e.preventDefault();
        handleFinalizeSale();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tab, caixaAtivo, handleFinalizeSale]);

  async function handleAbrirCaixa(e: React.FormEvent) {
    e.preventDefault();
    setOpeningCaixa(true);
    try {
      const opened = await apiFetch<Caixa>('/api/caixas/abrir', {
        method: 'POST',
        body: JSON.stringify({ valor_inicial: Number(valorInicial) }),
      });
      setCaixaAtivo(opened);
      notify('success', `Caixa #${opened.id} aberto com ${formatBRL(opened.valor_inicial)}.`);
      await loadBase();
      setTab('pdv');
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setOpeningCaixa(false);
    }
  }

  async function handleCaixaMov(e: React.FormEvent) {
    e.preventDefault();
    if (!caixaAtivo) return;
    try {
      await apiFetch(`/api/caixas/${caixaAtivo.id}/movimentacao`, {
        method: 'POST',
        body: JSON.stringify({
          tipo: movTipo,
          valor: Number(movValor),
          descricao: movDesc,
        }),
      });
      notify(
        'success',
        movTipo === 'ENTRADA_MANUAL'
          ? 'Suprimento lançado no caixa.'
          : 'Retirada (sangria) registrada no caixa.'
      );
      setMovValor('');
      setMovDesc('');
      await loadBase();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleFecharCaixa(e: React.FormEvent) {
    e.preventDefault();
    if (!caixaAtivo) return;
    setClosingCaixa(true);
    try {
      const closed = await apiFetch<Caixa>(`/api/caixas/${caixaAtivo.id}/fechar`, {
        method: 'POST',
        body: JSON.stringify({
          valor_contado_dinheiro: Number(valorContado),
          justificativa_divergencia: justificativa,
        }),
      });
      notify('success', `Caixa #${closed.id} fechado e salvo no histórico.`);
      setCaixaAtivo(null);
      setValorContado('');
      setJustificativa('');
      await loadBase();
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setClosingCaixa(false);
    }
  }

  async function openReceiptById(vendaId: number) {
    try {
      const data = await apiFetch<ReceiptData>(`/api/vendas/${vendaId}`);
      setReceipt(data);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function downloadReceiptPdfById(vendaId: number) {
    try {
      const data = await apiFetch<ReceiptData>(`/api/vendas/${vendaId}`);
      downloadReceiptPdf(data);
      notify('success', `PDF da venda ${data.venda.numero_venda} baixado.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function openCaixaDetails(caixaId: number) {
    try {
      const data = await apiFetch(`/api/caixas/${caixaId}`);
      setCaixaDetail(data);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  const saldoEsperadoAtual = caixaAtivo
    ? Math.round(
        (caixaAtivo.valor_inicial +
          caixaAtivo.total_dinheiro +
          caixaAtivo.total_entradas -
          caixaAtivo.total_retiradas) *
          100
      ) / 100
    : 0;

  const diferencaAtual =
    valorContado !== ''
      ? Math.round((Number(valorContado) - saldoEsperadoAtual) * 100) / 100
      : 0;

  const quickProducts = produtos.filter((p) => {
    const q = searchProd.trim().toLowerCase();
    if (!q) return false;
    return (
      p.nome.toLowerCase().includes(q) ||
      p.codigo_qr.toLowerCase().includes(q) ||
      p.codigo_interno.toLowerCase().includes(q)
    );
  });

  if (loadingCaixa) {
    return <div className="p-10 text-center text-sm text-slate-500">Carregando Caixa / PDV...</div>;
  }

  // If Seller has NO open cash register yet -> Force Abertura de Caixa
  if (!isAdminOnly && !caixaAtivo && tab !== 'historico') {
    return (
      <div className="max-w-lg mx-auto mt-6 space-y-4">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-slate-900 dark:bg-orange-600 text-white flex items-center justify-center">
              <Unlock className="w-5 h-5" />
            </div>
            <div>
              <div className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                Caixa Individual · {user.nome}
              </div>
              <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
                Abertura de Caixa
              </h1>
            </div>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-400">
            Informe o fundo de troco inicial em dinheiro para abrir seu caixa individual e iniciar as vendas no PDV.
          </p>

          <form onSubmit={handleAbrirCaixa} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Valor Inicial em Dinheiro (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={valorInicial}
                onChange={(e) => setValorInicial(e.target.value)}
                className="w-full px-4 py-3 text-xl font-mono font-bold rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={openingCaixa}
              className="w-full py-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold transition-colors"
            >
              {openingCaixa ? 'Abrindo caixa...' : 'Abrir Meu Caixa e Ir para o PDV'}
            </button>
          </form>

          {caixasList.length > 0 && (
            <div className="pt-4 border-t border-slate-100 dark:border-slate-800 text-center">
              <button
                onClick={() => setTab('historico')}
                className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
              >
                Consultar histórico de vendas e caixas anteriores →
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-900 text-white px-4 py-3">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-orange-600 flex items-center justify-center shrink-0">
            <ShoppingCart className="w-4 h-4 text-white" />
          </div>
          <div>
            <div className="text-xs text-slate-300">
              {isAdminOnly
                ? 'Modo Administrador · Monitoramento de Caixas e Vendas'
                : `Caixa #${caixaAtivo?.id || '—'} · Operador: ${user.nome}`}
            </div>
            <div className="text-sm font-bold">
              {caixaAtivo
                ? `Vendido hoje neste caixa: ${formatBRL(caixaAtivo.total_geral_vendido)} (${caixaAtivo.quantidade_vendas} vendas)`
                : 'Plataforma 3 · Caixa Eletrônico e PDV'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {!isAdminOnly && caixaAtivo && (
            <>
              <button
                onClick={() => setTab('pdv')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'pdv'
                    ? 'bg-orange-600 text-white'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                Frente de Caixa (PDV)
              </button>
              <button
                onClick={() => setTab('caixa')}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  tab === 'caixa'
                    ? 'bg-orange-600 text-white'
                    : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                Movimentar / Fechar Caixa
              </button>
            </>
          )}
          <button
            onClick={() => setTab('historico')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tab === 'historico'
                ? 'bg-orange-600 text-white'
                : 'bg-slate-800 text-slate-200 hover:bg-slate-700'
            }`}
          >
            Histórico de Vendas & Caixas
          </button>
        </div>
      </div>

      {/* TAB 1: PDV */}
      {tab === 'pdv' && caixaAtivo && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 7 cols: Scanner + Quick Search + Cart */}
          <div className="lg:col-span-7 space-y-5">
            {showScanner ? (
              <QrScanner
                onScan={handleQrScan}
                continuous={true}
                cooldownMs={900}
                accent="orange"
                title="Leitor Contínuo de QR Code (PDV)"
                onClose={() => setShowScanner(false)}
              />
            ) : (
              <button
                onClick={() => setShowScanner(true)}
                className="w-full py-3 rounded-xl border border-dashed border-orange-400 bg-orange-50/70 dark:bg-orange-950/30 text-orange-700 dark:text-orange-300 text-sm font-semibold inline-flex items-center justify-center gap-2"
              >
                <QrCode className="w-4 h-4" /> Reabrir Leitor de QR Code
              </button>
            )}

            {/* Quick Product Search */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchProd}
                  onChange={(e) => setSearchProd(e.target.value)}
                  placeholder="Busca rápida por nome, código QR ou código interno..."
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              {quickProducts.length > 0 && (
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-44 overflow-y-auto pt-1">
                  {quickProducts.slice(0, 6).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        addProductToCart(p);
                        setSearchProd('');
                      }}
                      className="w-full py-2 px-2 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-slate-800 rounded-lg text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {p.nome}
                        </div>
                        <div className="font-mono text-slate-500">
                          {p.codigo_qr} · Estoque: {p.estoque_atual} un
                        </div>
                      </div>
                      <span className="font-mono font-bold text-orange-600 dark:text-orange-400 shrink-0">
                        {formatBRL(p.preco_venda)}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Cart Items */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  Itens no Carrinho ({totalItens})
                </h2>
                {cart.length > 0 && (
                  <button
                    type="button"
                    onClick={clearCart}
                    className="text-xs font-semibold text-red-600 hover:underline"
                  >
                    Limpar carrinho
                  </button>
                )}
              </div>

              {cart.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-500">
                  Escaneie um QR Code ou busque um produto acima para iniciar a venda.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {cart.map((item, idx) => (
                    <div
                      key={item.lineId}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-orange-600 dark:text-orange-400 font-bold shrink-0">
                            #{String(idx + 1).padStart(2, '0')}
                          </span>
                          <span className="font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                            {item.produto.nome}
                          </span>
                          <button
                            type="button"
                            onClick={() => setInfoProduto(item.produto)}
                            className="text-slate-400 hover:text-blue-600 shrink-0"
                            title="Consultar detalhes do produto"
                          >
                            <Info className="w-4 h-4" />
                          </button>
                        </div>
                        <div className="text-xs font-mono text-slate-500">
                          {item.produto.codigo_qr} · Unit: {formatBRL(item.produto.preco_venda)} · Disp:{' '}
                          {item.produto.estoque_atual}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3">
                        <div className="inline-flex items-center rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.lineId, -1)}
                            className="p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700 rounded-l-xl"
                            aria-label="Diminuir quantidade"
                          >
                            <Minus className="w-4 h-4" />
                          </button>
                          <span className="px-3 font-mono font-bold text-sm tabular-nums min-w-[2.2rem] text-center">
                            {item.quantidade}
                          </span>
                          <button
                            type="button"
                            onClick={() => updateCartQty(item.lineId, 1)}
                            className="p-2 text-slate-700 dark:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-700 rounded-r-xl"
                            aria-label="Aumentar quantidade"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>

                        <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums min-w-[5.5rem] text-right">
                          {formatBRL(item.produto.preco_venda * item.quantidade)}
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setCart((prev) => prev.filter((c) => c.lineId !== item.lineId))
                          }
                          className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/50 rounded-lg"
                          title="Remover item"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right 5 cols: Checkout & Payment Panel (inspired by reference image) */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-5 lg:sticky lg:top-4">
            {/* Total Header */}
            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Total da Venda
              </div>
              <div className="text-4xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
                {formatBRL(totalLiquido)}
              </div>
              <div className="text-xs text-slate-500 mt-1 font-mono">
                Subtotal: {formatBRL(subtotal)}
              </div>
            </div>

            {/* 2x2 Grid: Itens, Desconto, Acréscimo, Troco */}
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500">Itens</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {totalItens}
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <label className="block text-xs text-red-600 dark:text-red-400 font-medium">
                  Desconto (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={descontoInput}
                  onChange={(e) => setDescontoInput(e.target.value)}
                  className="w-full mt-0.5 text-base font-bold font-mono tabular-nums bg-transparent text-red-600 dark:text-red-400 focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <label className="block text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  Acréscimo (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min={0}
                  value={acrescimoInput}
                  onChange={(e) => setAcrescimoInput(e.target.value)}
                  className="w-full mt-0.5 text-base font-bold font-mono tabular-nums bg-transparent text-emerald-700 dark:text-emerald-400 focus:outline-none"
                />
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3">
                <div className="text-xs text-slate-500">Troco</div>
                <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                  {formatBRL(trocoCalculado)}
                </div>
              </div>
            </div>

            {/* Payment Method */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Forma de Pagamento
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSplitMode(!splitMode);
                    setSplitLines([]);
                  }}
                  className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1 rounded-lg border transition-colors ${
                    splitMode
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  <Split className="w-3.5 h-3.5" />
                  {splitMode ? 'Pagamento Dividido Ativo' : 'Dividir Pagamento'}
                </button>
              </div>

              {!splitMode ? (
                <>
                  <div className="grid grid-cols-4 gap-2">
                    {[
                      { id: 'DINHEIRO', label: 'Dinheiro', icon: Banknote },
                      { id: 'PIX', label: 'PIX', icon: Smartphone },
                      { id: 'CARTAO', label: 'Cartão', icon: CreditCard },
                      { id: 'OUTROS', label: 'Outros', icon: MoreHorizontal },
                    ].map((m) => {
                      const Icon = m.icon;
                      const active = payMethod === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPayMethod(m.id as PayMethod)}
                          className={`flex flex-col items-center justify-center gap-1.5 py-3 px-2 rounded-xl border text-xs font-semibold transition-colors ${
                            active
                              ? 'border-slate-900 bg-slate-900 text-white dark:border-orange-500 dark:bg-orange-600'
                              : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {payMethod === 'DINHEIRO' && (
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
                        Valor Recebido (R$)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        placeholder={totalLiquido.toFixed(2)}
                        value={valorRecebidoInput}
                        onChange={(e) => setValorRecebidoInput(e.target.value)}
                        className="w-full px-4 py-3 text-lg font-mono font-bold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setValorRecebidoInput(totalLiquido.toFixed(2))}
                          className="px-2.5 py-1 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-mono font-semibold"
                        >
                          Exato ({formatBRL(totalLiquido)})
                        </button>
                        {[20, 50, 100, 200].map((v) => (
                          <button
                            key={v}
                            type="button"
                            onClick={() => setValorRecebidoInput(v.toFixed(2))}
                            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-mono"
                          >
                            R$ {v}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Falta lançar:</span>
                    <span className="font-mono font-bold text-orange-600 dark:text-orange-400">
                      {formatBRL(splitRestante)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <select
                      value={splitForma}
                      onChange={(e) => setSplitForma(e.target.value as PayMethod)}
                      className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="DINHEIRO">Dinheiro</option>
                      <option value="PIX">PIX</option>
                      <option value="CARTAO">Cartão</option>
                      <option value="OUTROS">Outros</option>
                    </select>
                    <input
                      type="number"
                      step="0.01"
                      min={0.01}
                      placeholder={`Valor (${splitRestante.toFixed(2)})`}
                      value={splitValor}
                      onChange={(e) => setSplitValor(e.target.value)}
                      className="px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                  {splitForma === 'DINHEIRO' && (
                    <input
                      type="number"
                      step="0.01"
                      placeholder="Valor entregue em notas (opcional se exato)"
                      value={splitRecebido}
                      onChange={(e) => setSplitRecebido(e.target.value)}
                      className="w-full px-2.5 py-2 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  )}
                  <button
                    type="button"
                    onClick={addSplitLine}
                    className="w-full py-2 rounded-lg bg-slate-900 dark:bg-slate-700 text-white text-xs font-semibold"
                  >
                    + Adicionar Parcela
                  </button>

                  {splitLines.length > 0 && (
                    <div className="divide-y divide-slate-200 dark:divide-slate-700 text-xs">
                      {splitLines.map((l) => (
                        <div key={l.id} className="py-1.5 flex items-center justify-between">
                          <span>
                            {l.forma}
                            {l.forma === 'DINHEIRO' && l.valor_recebido > l.valor
                              ? ` (Rec: ${formatBRL(l.valor_recebido)})`
                              : ''}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold">{formatBRL(l.valor)}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setSplitLines((prev) => prev.filter((x) => x.id !== l.id))
                              }
                              className="text-red-500"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={submittingSale || cart.length === 0}
              onClick={handleFinalizeSale}
              className="w-full py-4 px-5 rounded-xl bg-orange-600 hover:bg-orange-700 disabled:opacity-45 text-white font-bold text-base inline-flex items-center justify-center gap-2.5 transition-colors shadow-sm"
            >
              <Check className="w-5 h-5" />
              <span>{submittingSale ? 'Processando venda...' : 'Finalizar Venda'}</span>
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-orange-800/70">F10</span>
            </button>
          </div>
        </div>
      )}

      {/* TAB 2: SUPRIMENTO, SANGRIA & FECHAMENTO DE CAIXA */}
      {tab === 'caixa' && caixaAtivo && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Resumo + Suprimento/Sangria */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Resumo do Caixa #{caixaAtivo.id}
              </h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Saldo Inicial</div>
                  <div className="font-mono font-bold text-sm mt-0.5">
                    {formatBRL(caixaAtivo.valor_inicial)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Vendas em Dinheiro</div>
                  <div className="font-mono font-bold text-sm mt-0.5">
                    {formatBRL(caixaAtivo.total_dinheiro)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Vendas via PIX</div>
                  <div className="font-mono font-bold text-sm mt-0.5">
                    {formatBRL(caixaAtivo.total_pix)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Vendas em Cartão</div>
                  <div className="font-mono font-bold text-sm mt-0.5">
                    {formatBRL(caixaAtivo.total_cartao)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Outros Pagamentos</div>
                  <div className="font-mono font-bold text-sm mt-0.5">
                    {formatBRL(caixaAtivo.total_outros)}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <div className="text-slate-500">Entradas / Retiradas</div>
                  <div className="font-mono font-bold text-sm mt-0.5">
                    +{formatBRL(caixaAtivo.total_entradas)} / -{formatBRL(caixaAtivo.total_retiradas)}
                  </div>
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-900 text-white flex items-center justify-between">
                <span className="text-xs font-semibold">Saldo Esperado em Dinheiro na Gaveta</span>
                <span className="text-xl font-mono font-bold tabular-nums">
                  {formatBRL(saldoEsperadoAtual)}
                </span>
              </div>
            </div>

            <form
              onSubmit={handleCaixaMov}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
            >
              <div className="flex items-center gap-2">
                <ArrowUpDown className="w-4 h-4 text-orange-600" />
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Suprimento (Entrada) ou Sangria (Retirada)
                </h2>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={movTipo}
                  onChange={(e) => setMovTipo(e.target.value as any)}
                  className="px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="ENTRADA_MANUAL">Entrada Manual (Suprimento)</option>
                  <option value="RETIRADA">Retirada (Sangria)</option>
                </select>
                <input
                  type="number"
                  step="0.01"
                  min={0.01}
                  required
                  placeholder="Valor (R$)"
                  value={movValor}
                  onChange={(e) => setMovValor(e.target.value)}
                  className="px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <input
                type="text"
                required
                placeholder="Motivo / descrição da movimentação..."
                value={movDesc}
                onChange={(e) => setMovDesc(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-700 text-white text-sm font-semibold"
              >
                Registrar Movimentação no Caixa
              </button>
            </form>
          </div>

          {/* Fechamento de Caixa */}
          <form
            onSubmit={handleFecharCaixa}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
          >
            <div className="flex items-center gap-2.5">
              <Lock className="w-5 h-5 text-orange-600" />
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Fechamento de Caixa
                </h2>
                <p className="text-xs text-slate-500">
                  Conte as cédulas e moedas físicas na gaveta e informe o valor total abaixo.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Valor Contado Fisicamente em Dinheiro (R$)
              </label>
              <input
                type="number"
                step="0.01"
                min={0}
                required
                value={valorContado}
                onChange={(e) => setValorContado(e.target.value)}
                placeholder={saldoEsperadoAtual.toFixed(2)}
                className="w-full px-4 py-3 text-xl font-mono font-bold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            {valorContado !== '' && (
              <div
                className={`p-4 rounded-xl border text-sm flex items-center justify-between ${
                  Math.abs(diferencaAtual) < 0.01
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-900 dark:text-emerald-300'
                    : 'bg-amber-50 border-amber-200 text-amber-900 dark:bg-amber-950/40 dark:border-amber-900 dark:text-amber-200'
                }`}
              >
                <span className="font-medium">Diferença apurada:</span>
                <span className="font-mono font-bold tabular-nums">
                  {diferencaAtual >= 0 ? '+' : ''}
                  {formatBRL(diferencaAtual)}
                </span>
              </div>
            )}

            {valorContado !== '' && Math.abs(diferencaAtual) >= 0.01 && (
              <div>
                <label className="block text-xs font-semibold text-red-700 dark:text-red-400 mb-1.5">
                  Justificativa da Divergência (Obrigatória)
                </label>
                <textarea
                  rows={3}
                  required
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                  placeholder="Explique o motivo da sobra ou falta de caixa..."
                  className="w-full px-3 py-2 text-sm rounded-xl border border-red-300 dark:border-red-800 bg-red-50/40 dark:bg-slate-800"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={closingCaixa}
              className="w-full py-3.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-sm font-bold"
            >
              {closingCaixa ? 'Encerrando...' : 'Encerrar e Registrar Fechamento de Caixa'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 3: HISTÓRICO DE VENDAS & CAIXAS */}
      {tab === 'historico' && (
        <div className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
              <History className="w-4 h-4 text-orange-600" />
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isAdminOnly ? 'Todos os Caixas Individuais' : 'Meus Caixas (Abertos e Fechados)'}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Caixa</th>
                    <th className="px-4 py-3">Vendedor</th>
                    <th className="px-4 py-3">Abertura</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Inicial</th>
                    <th className="px-4 py-3 text-right">Total Vendido</th>
                    <th className="px-4 py-3 text-right">Diferença</th>
                    <th className="px-4 py-3 text-right">Detalhes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {caixasList.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-mono font-bold">#{c.id}</td>
                      <td className="px-4 py-2.5 font-medium">{c.vendedor_nome}</td>
                      <td className="px-4 py-2.5 text-slate-500">{formatDateTime(c.aberto_em)}</td>
                      <td className="px-4 py-2.5 font-semibold">
                        <span
                          className={
                            c.status === 'ABERTO'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500'
                          }
                        >
                          {c.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatBRL(c.valor_inicial)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                        {formatBRL(c.total_geral_vendido)} ({c.quantidade_vendas})
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {c.status === 'FECHADO' ? formatBRL(c.diferenca) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={() => openCaixaDetails(c.id)}
                          className="text-orange-600 dark:text-orange-400 hover:underline font-semibold"
                        >
                          Consultar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {caixasList.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  Nenhum registro de caixa encontrado.
                </div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isAdminOnly ? 'Todas as Vendas Realizadas' : 'Minhas Vendas Realizadas'}
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-3">Venda</th>
                    <th className="px-4 py-3">Data / Hora</th>
                    <th className="px-4 py-3">Vendedor</th>
                    <th className="px-4 py-3">Formas</th>
                    <th className="px-4 py-3 text-right">Total</th>
                    <th className="px-4 py-3 text-right">Comissão</th>
                    <th className="px-4 py-3 text-right">Nota Fiscal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {vendasList.map((v) => (
                    <tr key={v.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">
                        {v.numero_venda}
                        {v.status === 'CANCELADA' && (
                          <span className="ml-1.5 text-red-600">(Cancelada)</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">{formatDateTime(v.criado_em)}</td>
                      <td className="px-4 py-2.5">{v.vendedor_nome}</td>
                      <td className="px-4 py-2.5 font-mono">{v.formas_pagamento || '—'}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                        {formatBRL(v.total_liquido)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatBRL(v.comissao_total)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            onClick={() => openReceiptById(v.id)}
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-semibold"
                          >
                            <Receipt className="w-3.5 h-3.5" /> Nota Fiscal
                          </button>
                          <button
                            onClick={() => downloadReceiptPdfById(v.id)}
                            className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 hover:underline font-semibold"
                            title="Baixar nota fiscal em PDF"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {vendasList.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  Nenhuma venda registrada ainda.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Product Info Modal */}
      {infoProduto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-xs font-mono text-blue-600 dark:text-blue-400">
                  {infoProduto.codigo_qr} · {infoProduto.codigo_interno}
                </div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  {infoProduto.nome}
                </h3>
              </div>
              <button onClick={() => setInfoProduto(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-400 space-y-1">
              <div>Categoria: {infoProduto.categoria_nome || 'Sem categoria'}</div>
              <div>Fabricante: {infoProduto.fabricante || '—'}</div>
              <div>Estoque disponível: {infoProduto.estoque_atual} unidades</div>
              <div className="pt-2 text-slate-700 dark:text-slate-300">
                {infoProduto.descricao || 'Sem descrição adicional.'}
              </div>
            </div>
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <span className="font-mono font-bold text-lg text-orange-600">
                {formatBRL(infoProduto.preco_venda)}
              </span>
              <button
                onClick={() => setInfoProduto(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Caixa Detail Modal */}
      {caixaDetail && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-8">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 dark:text-slate-100">
                Conferência do Caixa #{caixaDetail.caixa.id} · {caixaDetail.caixa.vendedor_nome}
              </h3>
              <button onClick={() => setCaixaDetail(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <div className="p-6 space-y-5 max-h-[78vh] overflow-y-auto text-xs">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                  <div className="text-slate-500">Inicial</div>
                  <div className="font-mono font-bold">{formatBRL(caixaDetail.caixa.valor_inicial)}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                  <div className="text-slate-500">Dinheiro</div>
                  <div className="font-mono font-bold">{formatBRL(caixaDetail.caixa.total_dinheiro)}</div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                  <div className="text-slate-500">PIX / Cartão</div>
                  <div className="font-mono font-bold">
                    {formatBRL(
                      Number(caixaDetail.caixa.total_pix) + Number(caixaDetail.caixa.total_cartao)
                    )}
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800">
                  <div className="text-slate-500">Total Geral</div>
                  <div className="font-mono font-bold">
                    {formatBRL(caixaDetail.caixa.total_geral_vendido)}
                  </div>
                </div>
              </div>

              {caixaDetail.caixa.status === 'FECHADO' && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                  <div>
                    Fechado em: <strong>{formatDateTime(caixaDetail.caixa.fechado_em)}</strong>
                  </div>
                  <div>
                    Saldo esperado em dinheiro:{' '}
                    <strong className="font-mono">
                      {formatBRL(caixaDetail.caixa.saldo_esperado_dinheiro)}
                    </strong>{' '}
                    · Valor contado:{' '}
                    <strong className="font-mono">
                      {formatBRL(caixaDetail.caixa.valor_contado_dinheiro)}
                    </strong>{' '}
                    · Diferença:{' '}
                    <strong className="font-mono">{formatBRL(caixaDetail.caixa.diferenca)}</strong>
                  </div>
                  {caixaDetail.caixa.justificativa_divergencia && (
                    <div className="text-amber-700 dark:text-amber-400">
                      Justificativa: {caixaDetail.caixa.justificativa_divergencia}
                    </div>
                  )}
                </div>
              )}

              <div>
                <h4 className="font-bold text-sm mb-2">Notas Fiscais / Vendas deste Caixa</h4>
                {!caixaDetail.vendas || caixaDetail.vendas.length === 0 ? (
                  <p className="text-slate-500 py-2">Nenhuma venda registrada neste caixa.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                    {caixaDetail.vendas.map((v: Venda) => (
                      <div key={v.id} className="px-3 py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <span className="font-mono font-bold">{v.numero_venda}</span>
                          {v.status === 'CANCELADA' && (
                            <span className="ml-1.5 text-red-600 font-semibold">(Cancelada)</span>
                          )}
                          <div className="text-[11px] text-slate-500">
                            {formatDateTime(v.criado_em)}
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <span className="font-mono font-bold tabular-nums">
                            {formatBRL(v.total_liquido)}
                          </span>
                          <button
                            type="button"
                            onClick={() => openReceiptById(v.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400 font-semibold hover:underline"
                          >
                            <Receipt className="w-3.5 h-3.5" /> Ver Nota
                          </button>
                          <button
                            type="button"
                            onClick={() => downloadReceiptPdfById(v.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-orange-50 dark:bg-orange-950/60 text-orange-700 dark:text-orange-400 font-semibold hover:underline"
                            title="Baixar nota fiscal em PDF"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <h4 className="font-bold text-sm mb-2">Movimentações do Caixa</h4>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {caixaDetail.movimentacoes.map((m: any) => (
                    <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-semibold">{m.tipo}</span> · {m.forma_pagamento} ·{' '}
                        <span className="text-slate-500">{m.descricao}</span>
                      </div>
                      <span className="font-mono font-bold">{formatBRL(m.valor)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      <ReceiptModal receipt={receipt} onClose={() => setReceipt(null)} />
    </div>
  );
}
