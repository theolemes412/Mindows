import { useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  History,
  Plus,
  Search,
  QrCode,
  Edit3,
  Power,
  Printer,
  AlertTriangle,
  X,
  Camera,
  Upload,
} from 'lucide-react';
import { apiFetch, formatBRL, formatDateTime, translateMovementType } from '../lib/api';
import type { AuthUser, Categoria, EstoqueMovimentacao, Produto } from '../types';
import { QrScanner } from '../components/QrScanner';
import { QrPrintSheetModal } from '../components/QrPrintSheetModal';
import { CsvImportModal } from '../components/CsvImportModal';
import { MiniBarChart } from '../components/MiniBarChart';

type Tab = 'dashboard' | 'produtos' | 'entrada' | 'saida' | 'historico';

export function EstoquePlatform({
  user,
  notify,
}: {
  user: AuthUser;
  notify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const [tab, setTab] = useState<Tab>('dashboard');
  const [loading, setLoading] = useState(true);

  const [dashboard, setDashboard] = useState<any>(null);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [movimentacoes, setMovimentacoes] = useState<EstoqueMovimentacao[]>([]);

  // Filters
  const [busca, setBusca] = useState('');
  const [filtroCat, setFiltroCat] = useState('');
  const [filtroStatus, setFiltroStatus] = useState('');
  const [histProdutoId, setHistProdutoId] = useState('');
  const [histTipo, setHistTipo] = useState('');
  const [histInicio, setHistInicio] = useState('');
  const [histFim, setHistFim] = useState('');

  // Product modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProd, setEditingProd] = useState<Produto | null>(null);
  const [scanInModal, setScanInModal] = useState(false);
  const [showQrSheet, setShowQrSheet] = useState(false);
  const [showCsvImport, setShowCsvImport] = useState(false);

  const [formProd, setFormProd] = useState({
    nome: '',
    codigo_qr: '',
    categoria_id: '',
    fabricante: '',
    descricao: '',
    preco_compra: '',
    preco_venda: '',
    estoque_atual: '0',
    estoque_minimo: '5',
  });

  // New Category inline
  const [newCatName, setNewCatName] = useState('');

  // Entrada de mercadoria
  const [entradaProd, setEntradaProd] = useState<Produto | null>(null);
  const [notFoundQr, setNotFoundQr] = useState<string | null>(null);
  const [pendingEntryAfterCreate, setPendingEntryAfterCreate] = useState(false);
  const [entradaQtd, setEntradaQtd] = useState('1');
  const [entradaMotivo, setEntradaMotivo] = useState('Recebimento de mercadoria');
  const [entradaSubmitting, setEntradaSubmitting] = useState(false);

  // Saída manual
  const [saidaProdId, setSaidaProdId] = useState('');
  const [saidaTipo, setSaidaTipo] = useState('SAIDA_AVARIA');
  const [saidaQtd, setSaidaQtd] = useState('1');
  const [saidaMotivo, setSaidaMotivo] = useState('');
  const [saidaSubmitting, setSaidaSubmitting] = useState(false);

  async function loadAll() {
    setLoading(true);
    try {
      const [dash, prods, cats] = await Promise.all([
        apiFetch('/api/estoque/dashboard'),
        apiFetch<Produto[]>('/api/produtos'),
        apiFetch<Categoria[]>('/api/categorias'),
      ]);
      setDashboard(dash);
      setProdutos(prods);
      setCategorias(cats);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadMovimentacoes() {
    try {
      const qs = new URLSearchParams();
      if (histProdutoId) qs.set('produto_id', histProdutoId);
      if (histTipo) qs.set('tipo', histTipo);
      if (histInicio) qs.set('data_inicio', histInicio);
      if (histFim) qs.set('data_fim', histFim);
      const rows = await apiFetch<EstoqueMovimentacao[]>(
        `/api/estoque/movimentacoes?${qs.toString()}`
      );
      setMovimentacoes(rows);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (tab === 'historico') {
      loadMovimentacoes();
    }
  }, [tab, histProdutoId, histTipo, histInicio, histFim]);

  if (user.papel !== 'ADMIN' && !user.pode_gerenciar_estoque) {
    return (
      <div className="max-w-xl mx-auto mt-12 rounded-2xl border border-red-200 dark:border-red-900 bg-white dark:bg-slate-900 p-8 text-center space-y-2">
        <AlertTriangle className="w-8 h-8 text-red-600 mx-auto" />
        <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100">Acesso Restrito</h2>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          O acesso à Plataforma de Estoque é restrito a administradores e funcionários autorizados pelo administrador.
        </p>
      </div>
    );
  }

  function openNewProductModal(prefillQr = '') {
    setEditingProd(null);
    setScanInModal(false);
    setFormProd({
      nome: '',
      codigo_qr: prefillQr,
      categoria_id: categorias[0]?.id ? String(categorias[0].id) : '',
      fabricante: '',
      descricao: '',
      preco_compra: '',
      preco_venda: '',
      estoque_atual: '0',
      estoque_minimo: '5',
    });
    setModalOpen(true);
  }

  function openEditProductModal(p: Produto) {
    setEditingProd(p);
    setScanInModal(false);
    setFormProd({
      nome: p.nome,
      codigo_qr: p.codigo_qr,
      categoria_id: p.categoria_id ? String(p.categoria_id) : '',
      fabricante: p.fabricante,
      descricao: p.descricao,
      preco_compra: String(p.preco_compra),
      preco_venda: String(p.preco_venda),
      estoque_atual: String(p.estoque_atual),
      estoque_minimo: String(p.estoque_minimo),
    });
    setModalOpen(true);
  }

  async function handleSaveProduct(e: React.FormEvent) {
    e.preventDefault();
    try {
      const cleanQr = formProd.codigo_qr.trim();
      const payload = {
        ...formProd,
        codigo_qr: cleanQr,
        codigo_interno: cleanQr,
        categoria_id: formProd.categoria_id ? Number(formProd.categoria_id) : null,
        preco_compra: Number(formProd.preco_compra || 0),
        preco_venda: Number(formProd.preco_venda),
        estoque_atual: Number(formProd.estoque_atual || 0),
        estoque_minimo: Number(formProd.estoque_minimo || 5),
      };

      if (editingProd) {
        await apiFetch(`/api/produtos/${editingProd.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notify('success', 'Produto atualizado com sucesso.');
      } else {
        const created = await apiFetch<Produto>('/api/produtos', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('success', 'Produto cadastrado com o QR Code exato.');
        if (pendingEntryAfterCreate) {
          setPendingEntryAfterCreate(false);
          setNotFoundQr(null);
          setEntradaProd(created);
          setEntradaQtd('1');
        }
      }
      setModalOpen(false);
      await loadAll();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleToggleStatus(p: Produto) {
    const next = p.status === 'ATIVO' ? 'INATIVO' : 'ATIVO';
    try {
      await apiFetch(`/api/produtos/${p.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      notify('success', `Produto ${next === 'ATIVO' ? 'reativado' : 'inativado'}.`);
      await loadAll();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const cat = await apiFetch<Categoria>('/api/categorias', {
        method: 'POST',
        body: JSON.stringify({ nome: newCatName.trim() }),
      });
      setCategorias((prev) => [...prev, cat]);
      setFormProd((prev) => ({ ...prev, categoria_id: String(cat.id) }));
      setNewCatName('');
      notify('success', `Categoria "${cat.nome}" criada.`);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleScanEntrada(code: string) {
    try {
      const prod = await apiFetch<Produto>(`/api/produtos/by-qr/${encodeURIComponent(code)}`);
      setNotFoundQr(null);
      setEntradaProd(prod);
      setEntradaQtd('1');
      notify('info', `Produto identificado: ${prod.nome}`);
    } catch {
      setEntradaProd(null);
      setNotFoundQr(code);
    }
  }

  async function handleConfirmEntrada(e: React.FormEvent) {
    e.preventDefault();
    if (!entradaProd) return;
    setEntradaSubmitting(true);
    try {
      const res = await apiFetch('/api/estoque/entrada', {
        method: 'POST',
        body: JSON.stringify({
          produto_id: entradaProd.id,
          quantidade: Number(entradaQtd),
          motivo: entradaMotivo,
        }),
      });
      notify(
        'success',
        `Entrada registrada: ${res.produto} (${res.estoque_anterior} → ${res.estoque_posterior} un).`
      );
      setEntradaProd(null);
      setNotFoundQr(null);
      await loadAll();
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setEntradaSubmitting(false);
    }
  }

  async function handleScanSaida(code: string) {
    try {
      const prod = await apiFetch<Produto>(`/api/produtos/by-qr/${encodeURIComponent(code)}`);
      setSaidaProdId(String(prod.id));
      notify('info', `Produto selecionado: ${prod.nome}`);
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleConfirmSaida(e: React.FormEvent) {
    e.preventDefault();
    setSaidaSubmitting(true);
    try {
      const res = await apiFetch('/api/estoque/saida', {
        method: 'POST',
        body: JSON.stringify({
          produto_id: Number(saidaProdId),
          tipo: saidaTipo,
          quantidade: Number(saidaQtd),
          motivo: saidaMotivo,
        }),
      });
      notify(
        'success',
        `Saída registrada: ${res.produto} (${res.estoque_anterior} → ${res.estoque_posterior} un).`
      );
      setSaidaMotivo('');
      setSaidaQtd('1');
      await loadAll();
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setSaidaSubmitting(false);
    }
  }

  const filteredProducts = produtos.filter((p) => {
    const q = busca.trim().toLowerCase();
    const matchText =
      !q ||
      p.nome.toLowerCase().includes(q) ||
      p.codigo_qr.toLowerCase().includes(q) ||
      p.codigo_interno.toLowerCase().includes(q) ||
      p.fabricante.toLowerCase().includes(q);
    const matchCat = !filtroCat || String(p.categoria_id) === filtroCat;
    const matchStatus = !filtroStatus || p.status === filtroStatus;
    return matchText && matchCat && matchStatus;
  });

  const navItems: Array<{ id: Tab; label: string; icon: any }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'produtos', label: 'Produtos', icon: Package },
    { id: 'entrada', label: 'Entrada QR', icon: ArrowDownToLine },
    { id: 'saida', label: 'Saída Manual', icon: ArrowUpFromLine },
    { id: 'historico', label: 'Histórico', icon: History },
  ];

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      {/* Sidebar Desktop / Nav Mobile */}
      <aside className="lg:w-60 shrink-0">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1">
          <div className="px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
            Plataforma 1 · Estoque
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 min-w-0 space-y-6">
        {tab === 'dashboard' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Visão Geral do Estoque
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Monitoramento em tempo real de unidades, alertas e movimentações.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setTab('entrada')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  <QrCode className="w-4 h-4" />
                  Registrar Entrada QR
                </button>
              </div>
            </div>

            {loading || !dashboard ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                  />
                ))}
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Produtos Cadastrados
                    </div>
                    <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                      {dashboard.stats.total_produtos}
                    </div>
                    <div className="text-xs text-slate-500 mt-2">
                      Valor em venda: {formatBRL(dashboard.stats.valor_estoque_venda)}
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Unidades em Estoque
                    </div>
                    <div className="text-3xl font-bold font-mono tabular-nums text-blue-600 dark:text-blue-400 mt-1">
                      {dashboard.stats.total_unidades}
                    </div>
                    <div className="text-xs text-slate-500 mt-2">Disponíveis para venda no PDV</div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Estoque Baixo
                    </div>
                    <div className="text-3xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                      {dashboard.stats.estoque_baixo || 0}
                    </div>
                    <div className="text-xs text-amber-700 dark:text-amber-400 mt-2">
                      Abaixo ou igual ao mínimo
                    </div>
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      Sem Estoque
                    </div>
                    <div className="text-3xl font-bold font-mono tabular-nums text-red-600 dark:text-red-400 mt-1">
                      {dashboard.stats.sem_estoque || 0}
                    </div>
                    <div className="text-xs text-red-600 dark:text-red-400 mt-2">
                      Reposição imediata necessária
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Produtos Mais Vendidos
                    </h2>
                    <MiniBarChart
                      data={(dashboard.maisVendidos || []).map((item: any) => ({
                        label: item.nome,
                        sublabel: `${item.total_vendido} un`,
                        value: Number(item.receita_gerada),
                      }))}
                      colorClass="bg-blue-600 dark:bg-blue-500"
                      formatValue={(v) => formatBRL(v)}
                      emptyText="Nenhuma venda registrada ainda."
                    />
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Alertas de Reposição
                    </h2>
                    {dashboard.alertasEstoque.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-500">
                        Todos os produtos ativos estão acima do estoque mínimo.
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {dashboard.alertasEstoque.map((p: Produto) => (
                          <div key={p.id} className="py-2.5 flex items-center justify-between gap-3 text-sm">
                            <div className="min-w-0">
                              <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                                {p.nome}
                              </div>
                              <div className="text-xs font-mono text-slate-500">
                                {p.codigo_qr} · Mínimo: {p.estoque_minimo} un
                              </div>
                            </div>
                            <span
                              className={`font-mono font-bold text-sm tabular-nums shrink-0 ${
                                p.estoque_atual === 0
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {p.estoque_atual} un
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Últimas Entradas
                    </h2>
                    {dashboard.ultimasEntradas.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4">Sem entradas registradas.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {dashboard.ultimasEntradas.map((m: EstoqueMovimentacao) => (
                          <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {m.produto_nome}
                              </div>
                              <div className="text-slate-500">
                                {formatDateTime(m.criado_em)} · {m.motivo}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                              +{m.quantidade}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                      Últimas Saídas
                    </h2>
                    {dashboard.ultimasSaidas.length === 0 ? (
                      <p className="text-xs text-slate-500 py-4">Sem saídas registradas.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                        {dashboard.ultimasSaidas.map((m: EstoqueMovimentacao) => (
                          <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {m.produto_nome}
                              </div>
                              <div className="text-slate-500">
                                {translateMovementType(m.tipo)} · {formatDateTime(m.criado_em)}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-red-600 dark:text-red-400 shrink-0">
                              -{m.quantidade}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {tab === 'produtos' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Catálogo de Produtos
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Cadastre produtos vinculando exatamente o QR Code fornecido.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => setShowCsvImport(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Upload className="w-4 h-4" />
                  Importar CSV
                </button>
                <button
                  onClick={() => setShowQrSheet(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <Printer className="w-4 h-4" />
                  Etiquetas QR
                </button>
                <button
                  onClick={() => {
                    setPendingEntryAfterCreate(false);
                    openNewProductModal();
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  Novo Produto
                </button>
              </div>
            </div>

            {/* Filters */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="sm:col-span-2 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar por nome, código QR, código interno ou fabricante..."
                  className="w-full pl-9 pr-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                />
              </div>
              <select
                value={filtroCat}
                onChange={(e) => setFiltroCat(e.target.value)}
                className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="">Todas as categorias</option>
                {categorias.map((c) => (
                  <option key={c.id} value={String(c.id)}>
                    {c.nome}
                  </option>
                ))}
              </select>
              <select
                value={filtroStatus}
                onChange={(e) => setFiltroStatus(e.target.value)}
                className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
              >
                <option value="">Todos os status</option>
                <option value="ATIVO">Ativos</option>
                <option value="INATIVO">Inativos</option>
              </select>
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-3">Produto</th>
                      <th className="px-4 py-3">Código QR</th>
                      <th className="px-4 py-3">Categoria · Fabricante</th>
                      <th className="px-4 py-3 text-right">Compra</th>
                      <th className="px-4 py-3 text-right">Venda</th>
                      <th className="px-4 py-3 text-right">Estoque</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredProducts.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {p.nome}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-blue-700 dark:text-blue-400">
                          {p.codigo_qr}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-400">
                          {p.categoria_nome || 'Sem categoria'} · {p.fabricante || '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatBRL(p.preco_compra)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatBRL(p.preco_venda)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                          <span
                            className={
                              p.estoque_atual === 0
                                ? 'text-red-600 dark:text-red-400'
                                : p.estoque_atual <= p.estoque_minimo
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-900 dark:text-slate-100'
                            }
                          >
                            {p.estoque_atual} un
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs font-medium">
                          <span
                            className={
                              p.status === 'ATIVO'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-slate-400'
                            }
                          >
                            {p.status === 'ATIVO' ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              onClick={() => openEditProductModal(p)}
                              className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              title="Editar produto"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => handleToggleStatus(p)}
                              className="p-2 rounded-lg text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                              title={p.status === 'ATIVO' ? 'Inativar produto' : 'Reativar produto'}
                            >
                              <Power className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {filteredProducts.length === 0 && (
                <div className="p-10 text-center text-sm text-slate-500">
                  Nenhum produto encontrado com os filtros atuais.
                </div>
              )}
            </div>

            {/* Mobile Cards */}
            <div className="grid grid-cols-1 gap-3 md:hidden">
              {filteredProducts.map((p) => (
                <div
                  key={p.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">{p.nome}</div>
                      <div className="text-xs font-mono text-blue-700 dark:text-blue-400">
                        Código QR / ID: {p.codigo_qr}
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-slate-500">
                      {p.status === 'ATIVO' ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500">
                    {p.categoria_nome || 'Sem categoria'} · {p.fabricante || '—'}
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatBRL(p.preco_venda)} · {p.estoque_atual} un
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => openEditProductModal(p)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => handleToggleStatus(p)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
                      >
                        {p.status === 'ATIVO' ? 'Inativar' : 'Ativar'}
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {tab === 'entrada' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Entrada de Mercadorias via QR Code
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Escaneie o QR Code do produto para identificar automaticamente e registrar a entrada no estoque.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <QrScanner
                onScan={handleScanEntrada}
                continuous={true}
                accent="blue"
                title="Leitor de Entrada no Estoque"
              />

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Produto Identificado
                </h2>
                {!entradaProd ? (
                  notFoundQr ? (
                    <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 p-5 space-y-4">
                      <div className="flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div className="space-y-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                            Produto não encontrado, deseja cadastrar novo?
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-400">
                            O código QR <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{notFoundQr}</span> ainda não possui cadastro no estoque.
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPendingEntryAfterCreate(true);
                            openNewProductModal(notFoundQr);
                          }}
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Sim, cadastrar novo produto
                        </button>
                        <button
                          type="button"
                          onClick={() => setNotFoundQr(null)}
                          className="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Não / Ler outro código
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                      Aguardando leitura de QR Code ou digitação manual do código...
                    </div>
                  )
                ) : (
                  <form onSubmit={handleConfirmEntrada} className="space-y-4">
                    <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 space-y-1">
                      <div className="text-xs font-mono text-blue-700 dark:text-blue-400">
                        Código QR / ID: {entradaProd.codigo_qr}
                      </div>
                      <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                        {entradaProd.nome}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        Fabricante: {entradaProd.fabricante || '—'} · Preço venda:{' '}
                        {formatBRL(entradaProd.preco_venda)}
                      </div>
                      <div className="pt-2 text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
                        Estoque atual: {entradaProd.estoque_atual} unidades
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Quantidade Recebida
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={entradaQtd}
                          onChange={(e) => setEntradaQtd(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Observação / Nota
                        </label>
                        <input
                          type="text"
                          value={entradaMotivo}
                          onChange={(e) => setEntradaMotivo(e.target.value)}
                          className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={entradaSubmitting}
                      className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                    >
                      {entradaSubmitting ? 'Confirmando...' : 'Confirmar Entrada no Estoque'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === 'saida' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Saída Manual de Mercadorias
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Registre baixas por avaria, perda, ajuste ou devolução ao fornecedor. (Vendas no PDV dão baixa automaticamente).
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
              <QrScanner
                onScan={handleScanSaida}
                continuous={true}
                accent="blue"
                title="Selecionar Produto por QR Code (Opcional)"
              />

              <form
                onSubmit={handleConfirmSaida}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
              >
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Dados da Baixa Manual
                </h2>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Produto
                  </label>
                  <select
                    required
                    value={saidaProdId}
                    onChange={(e) => setSaidaProdId(e.target.value)}
                    className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="">Selecione um produto...</option>
                    {produtos.map((p) => (
                      <option key={p.id} value={String(p.id)}>
                        {p.nome} ({p.codigo_qr}) — {p.estoque_atual} un
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Tipo de Saída
                    </label>
                    <select
                      value={saidaTipo}
                      onChange={(e) => setSaidaTipo(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    >
                      <option value="SAIDA_AVARIA">Avaria</option>
                      <option value="SAIDA_PERDA">Perda</option>
                      <option value="SAIDA_AJUSTE">Ajuste de Estoque</option>
                      <option value="SAIDA_DEVOLUCAO">Devolução ao Fornecedor</option>
                      <option value="SAIDA_OUTROS">Outros Motivos</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Quantidade
                    </label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={saidaQtd}
                      onChange={(e) => setSaidaQtd(e.target.value)}
                      className="w-full px-3 py-2.5 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Motivo Detalhado (Obrigatório)
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={saidaMotivo}
                    onChange={(e) => setSaidaMotivo(e.target.value)}
                    placeholder="Descreva o motivo da baixa de estoque..."
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saidaSubmitting}
                  className="w-full py-3 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
                >
                  {saidaSubmitting ? 'Registrando...' : 'Registrar Saída de Estoque'}
                </button>
              </form>
            </div>
          </div>
        )}

        {tab === 'historico' && (
          <div className="space-y-4">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Histórico de Movimentações
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Auditoria completa de entradas, saídas manuais, baixas automáticas do PDV e estornos.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <select
                value={histProdutoId}
                onChange={(e) => setHistProdutoId(e.target.value)}
                className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Todos os produtos</option>
                {produtos.map((p) => (
                  <option key={p.id} value={String(p.id)}>
                    {p.nome}
                  </option>
                ))}
              </select>
              <select
                value={histTipo}
                onChange={(e) => setHistTipo(e.target.value)}
                className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              >
                <option value="">Todos os tipos</option>
                <option value="ENTRADA">Entrada</option>
                <option value="SAIDA_VENDA">Saída (Venda PDV)</option>
                <option value="SAIDA_AVARIA">Saída (Avaria)</option>
                <option value="SAIDA_PERDA">Saída (Perda)</option>
                <option value="SAIDA_AJUSTE">Ajuste de Estoque</option>
                <option value="SAIDA_DEVOLUCAO">Devolução ao Fornecedor</option>
                <option value="ESTORNO_CANCELAMENTO">Estorno / Cancelamento</option>
              </select>
              <input
                type="date"
                value={histInicio}
                onChange={(e) => setHistInicio(e.target.value)}
                className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
              <input
                type="date"
                value={histFim}
                onChange={(e) => setHistFim(e.target.value)}
                className="px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              />
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-3">Data / Hora</th>
                      <th className="px-4 py-3">Produto</th>
                      <th className="px-4 py-3">Tipo</th>
                      <th className="px-4 py-3 text-right">Qtd</th>
                      <th className="px-4 py-3 text-right">Anterior → Posterior</th>
                      <th className="px-4 py-3">Responsável</th>
                      <th className="px-4 py-3">Motivo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {movimentacoes.map((m) => {
                      const isIn = m.tipo === 'ENTRADA' || m.tipo === 'ESTORNO_CANCELAMENTO';
                      return (
                        <tr key={m.id}>
                          <td className="px-4 py-3 font-mono whitespace-nowrap">
                            {formatDateTime(m.criado_em)}
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {m.produto_nome}
                            </div>
                            <div className="font-mono text-slate-500">{m.codigo_qr}</div>
                          </td>
                          <td className="px-4 py-3 font-medium">
                            <span
                              className={
                                isIn
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }
                            >
                              {translateMovementType(m.tipo)}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                            {isIn ? `+${m.quantidade}` : `-${m.quantidade}`}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                            {m.estoque_anterior} → {m.estoque_posterior}
                          </td>
                          <td className="px-4 py-3">{m.responsavel_nome || 'Sistema'}</td>
                          <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{m.motivo}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {movimentacoes.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500">
                  Nenhuma movimentação encontrada para os filtros selecionados.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Product Create/Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden my-8">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingProd ? 'Editar Produto' : 'Cadastrar Novo Produto'}
              </h3>
              <button
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProduct} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto">
              {scanInModal && (
                <QrScanner
                  continuous={false}
                  autoStart={true}
                  accent="blue"
                  title="Ler QR Code para Vincular ao Produto"
                  onScan={(code) => {
                    setFormProd((prev) => ({ ...prev, codigo_qr: code }));
                    setScanInModal(false);
                    notify('success', `Código QR capturado: ${code}`);
                  }}
                  onClose={() => setScanInModal(false)}
                />
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Código QR Único / Identificador Interno
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={formProd.codigo_qr}
                    onChange={(e) => setFormProd({ ...formProd, codigo_qr: e.target.value })}
                    placeholder="Ex: ELEC-MOUSE-001"
                    className="flex-1 px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                  <button
                    type="button"
                    onClick={() => setScanInModal(!scanInModal)}
                    className="px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    Ler QR
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 mt-1">
                  O identificador interno do produto será exatamente igual ao código QR informado.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Nome do Produto
                  </label>
                  <input
                    type="text"
                    required
                    value={formProd.nome}
                    onChange={(e) => setFormProd({ ...formProd, nome: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Fabricante / Origem
                  </label>
                  <input
                    type="text"
                    value={formProd.fabricante}
                    onChange={(e) => setFormProd({ ...formProd, fabricante: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Categoria
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={formProd.categoria_id}
                    onChange={(e) => setFormProd({ ...formProd, categoria_id: e.target.value })}
                    className="flex-1 px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="">Sem categoria</option>
                    {categorias.map((c) => (
                      <option key={c.id} value={String(c.id)}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={newCatName}
                      onChange={(e) => setNewCatName(e.target.value)}
                      placeholder="Nova categoria..."
                      className="px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={handleAddCategory}
                      className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Criar
                    </button>
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Descrição
                </label>
                <textarea
                  rows={2}
                  value={formProd.descricao}
                  onChange={(e) => setFormProd({ ...formProd, descricao: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Preço Compra (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    value={formProd.preco_compra}
                    onChange={(e) => setFormProd({ ...formProd, preco_compra: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Preço Venda (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min={0.01}
                    required
                    value={formProd.preco_venda}
                    onChange={(e) => setFormProd({ ...formProd, preco_venda: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                {!editingProd && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Estoque Inicial
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formProd.estoque_atual}
                      onChange={(e) => setFormProd({ ...formProd, estoque_atual: e.target.value })}
                      className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    Estoque Mínimo
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={formProd.estoque_minimo}
                    onChange={(e) => setFormProd({ ...formProd, estoque_minimo: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold"
                >
                  {editingProd ? 'Salvar Alterações' : 'Cadastrar Produto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showQrSheet && (
        <QrPrintSheetModal produtos={produtos} onClose={() => setShowQrSheet(false)} />
      )}

      {showCsvImport && (
        <CsvImportModal
          produtosExistentes={produtos}
          onClose={() => setShowCsvImport(false)}
          onImported={loadAll}
          notify={notify}
        />
      )}
    </div>
  );
}
