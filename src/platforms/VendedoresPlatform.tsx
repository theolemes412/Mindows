import { useEffect, useState } from 'react';
import {
  Users,
  Wallet,
  TrendingUp,
  Plus,
  Edit3,
  ShieldBan,
  CheckCircle2,
  Eye,
  X,
  Receipt,
  Ban,
  BarChart3,
  ShieldCheck,
  Download,
} from 'lucide-react';
import { apiFetch, formatBRL, formatCPF, formatDateTime } from '../lib/api';
import { downloadReceiptPdf } from '../lib/receiptPdf';
import type { AdminUser, AuthUser, Comissao, ComissaoPagamento, ReceiptData, Vendedor, Venda } from '../types';
import { MiniBarChart } from '../components/MiniBarChart';
import { ReceiptModal } from '../components/ReceiptModal';

type AdminTab = 'equipe' | 'admins' | 'comissoes' | 'geral';

export function VendedoresPlatform({
  user,
  notify,
}: {
  user: AuthUser;
  notify: (type: 'success' | 'error' | 'info', msg: string) => void;
}) {
  const isAdmin = user.papel === 'ADMIN';
  const [adminTab, setAdminTab] = useState<AdminTab>('equipe');
  const [loading, setLoading] = useState(true);

  // Seller personal panel data (used by Seller directly OR Admin inspecting a seller)
  const [selectedSellerId, setSelectedSellerId] = useState<number | null>(
    isAdmin ? null : user.vendedor_id
  );
  const [painel, setPainel] = useState<any>(null);

  // Admin data
  const [vendedores, setVendedores] = useState<Vendedor[]>([]);
  const [admins, setAdmins] = useState<AdminUser[]>([]);
  const [comissoes, setComissoes] = useState<Comissao[]>([]);
  const [pagamentosComissao, setPagamentosComissao] = useState<ComissaoPagamento[]>([]);
  const [relatorioGeral, setRelatorioGeral] = useState<any>(null);
  const [todasVendas, setTodasVendas] = useState<Venda[]>([]);

  // Seller Modal
  const [sellerModalOpen, setSellerModalOpen] = useState(false);
  const [editingSeller, setEditingSeller] = useState<Vendedor | null>(null);
  const [formSeller, setFormSeller] = useState({
    nome_completo: '',
    cpf: '',
    usuario: '',
    senha: '',
    percentual_comissao: '3.00',
    pode_gerenciar_estoque: false,
  });

  // Admin Modal
  const [adminModalOpen, setAdminModalOpen] = useState(false);
  const [editingAdmin, setEditingAdmin] = useState<AdminUser | null>(null);
  const [formAdmin, setFormAdmin] = useState({
    nome: '',
    usuario: '',
    senha: '',
  });

  // Pay commission modal
  const [payModalSeller, setPayModalSeller] = useState<Vendedor | null>(null);
  const [payObs, setPayObs] = useState('Pagamento mensal de comissões');

  // Receipt & Cancel modals
  const [receiptModal, setReceiptModal] = useState<ReceiptData | null>(null);
  const [cancelSaleTarget, setCancelSaleTarget] = useState<Venda | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelType, setCancelType] = useState<'CANCELAMENTO' | 'DEVOLUCAO'>('CANCELAMENTO');

  async function loadSellerPanel(vid: number) {
    setLoading(true);
    try {
      const data = await apiFetch(`/api/vendedores/${vid}/painel`);
      setPainel(data);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadAdminData() {
    setLoading(true);
    try {
      const [vList, aList, cList, pList, rel, vendasList] = await Promise.all([
        apiFetch<Vendedor[]>('/api/vendedores'),
        apiFetch<AdminUser[]>('/api/admins'),
        apiFetch<Comissao[]>('/api/comissoes'),
        apiFetch<ComissaoPagamento[]>('/api/comissoes/pagamentos'),
        apiFetch('/api/relatorios/geral'),
        apiFetch<Venda[]>('/api/vendas'),
      ]);
      setVendedores(vList);
      setAdmins(aList);
      setComissoes(cList);
      setPagamentosComissao(pList);
      setRelatorioGeral(rel);
      setTodasVendas(vendasList);
    } catch (err: any) {
      notify('error', err.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (isAdmin) {
      if (selectedSellerId) {
        loadSellerPanel(selectedSellerId);
      } else {
        loadAdminData();
      }
    } else if (user.vendedor_id) {
      loadSellerPanel(user.vendedor_id);
    } else {
      setLoading(false);
    }
  }, [isAdmin, selectedSellerId, user.vendedor_id]);

  function openNewSeller() {
    setEditingSeller(null);
    setFormSeller({
      nome_completo: '',
      cpf: '',
      usuario: '',
      senha: '',
      percentual_comissao: '3.00',
      pode_gerenciar_estoque: false,
    });
    setSellerModalOpen(true);
  }

  function openEditSeller(v: Vendedor) {
    setEditingSeller(v);
    setFormSeller({
      nome_completo: v.nome_completo,
      cpf: v.cpf,
      usuario: v.usuario,
      senha: '',
      percentual_comissao: String(v.percentual_comissao),
      pode_gerenciar_estoque: Boolean(v.pode_gerenciar_estoque),
    });
    setSellerModalOpen(true);
  }

  async function handleSaveSeller(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingSeller) {
        await apiFetch(`/api/vendedores/${editingSeller.id}`, {
          method: 'PUT',
          body: JSON.stringify(formSeller),
        });
        notify('success', 'Dados do vendedor atualizados.');
      } else {
        await apiFetch('/api/vendedores', {
          method: 'POST',
          body: JSON.stringify(formSeller),
        });
        notify('success', 'Vendedor cadastrado com sucesso.');
      }
      setSellerModalOpen(false);
      await loadAdminData();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleToggleSellerStatus(v: Vendedor) {
    const next = v.status === 'ATIVO' ? 'BLOQUEADO' : 'ATIVO';
    try {
      await apiFetch(`/api/vendedores/${v.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      notify('success', `Vendedor ${next === 'ATIVO' ? 'reativado' : 'bloqueado'}.`);
      await loadAdminData();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  function openNewAdmin() {
    setEditingAdmin(null);
    setFormAdmin({ nome: '', usuario: '', senha: '' });
    setAdminModalOpen(true);
  }

  function openEditAdmin(a: AdminUser) {
    setEditingAdmin(a);
    setFormAdmin({ nome: a.nome, usuario: a.usuario, senha: '' });
    setAdminModalOpen(true);
  }

  async function handleSaveAdmin(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingAdmin) {
        await apiFetch(`/api/admins/${editingAdmin.id}`, {
          method: 'PUT',
          body: JSON.stringify(formAdmin),
        });
        notify('success', 'Administrador atualizado.');
      } else {
        await apiFetch('/api/admins', {
          method: 'POST',
          body: JSON.stringify(formAdmin),
        });
        notify('success', 'Novo acesso de administrador criado.');
      }
      setAdminModalOpen(false);
      await loadAdminData();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handleToggleAdminAtivo(a: AdminUser) {
    const nextAtivo = a.ativo ? 0 : 1;
    try {
      await apiFetch(`/api/admins/${a.id}/ativo`, {
        method: 'PATCH',
        body: JSON.stringify({ ativo: nextAtivo }),
      });
      notify('success', `Administrador ${nextAtivo ? 'ativado' : 'desativado'}.`);
      await loadAdminData();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function handlePayCommissions(e: React.FormEvent) {
    e.preventDefault();
    if (!payModalSeller) return;
    try {
      const res = await apiFetch('/api/comissoes/pagar', {
        method: 'POST',
        body: JSON.stringify({
          vendedor_id: payModalSeller.id,
          observacao: payObs,
        }),
      });
      notify(
        'success',
        `Pagamento de ${formatBRL(res.valor_total)} registrado (${res.quantidade} comissões quitadas).`
      );
      setPayModalSeller(null);
      await loadAdminData();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  async function openReceipt(vendaId: number) {
    try {
      const data = await apiFetch<ReceiptData>(`/api/vendas/${vendaId}`);
      setReceiptModal(data);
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

  async function handleCancelSale(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelSaleTarget) return;
    try {
      const res = await apiFetch(`/api/vendas/${cancelSaleTarget.id}/cancelar`, {
        method: 'POST',
        body: JSON.stringify({ tipo: cancelType, motivo: cancelReason }),
      });
      notify(
        'success',
        `${cancelType === 'DEVOLUCAO' ? 'Devolução' : 'Cancelamento'} da venda ${res.numero_venda} concluído com estorno de estoque e comissão.`
      );
      setCancelSaleTarget(null);
      setCancelReason('');
      await loadAdminData();
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  // Render Individual Panel (Seller self-view OR Admin inspecting a specific seller)
  if (!isAdmin || selectedSellerId !== null) {
    if (!painel && loading) {
      return <div className="p-8 text-center text-sm text-slate-500">Carregando painel...</div>;
    }
    if (!painel) {
      return (
        <div className="p-8 text-center text-sm text-slate-500">
          Nenhum perfil de vendedor associado a este usuário.
        </div>
      );
    }

    const { vendedor, resumo, vendasPorDia, historicoVendas, historicoComissoes, pagamentosRecebidos } =
      painel;

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            {isAdmin && (
              <button
                onClick={() => {
                  setSelectedSellerId(null);
                  setPainel(null);
                }}
                className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline mb-1 inline-block"
              >
                ← Voltar para gestão da equipe
              </button>
            )}
            <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
              {vendedor.nome_completo}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Usuário: <span className="font-mono">{vendedor.usuario}</span> · CPF:{' '}
              {formatCPF(vendedor.cpf)} · Taxa atual de comissão:{' '}
              <strong className="text-emerald-700 dark:text-emerald-400">
                {Number(vendedor.percentual_comissao).toFixed(2)}%
              </strong>
            </p>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="text-xs font-medium text-slate-500">Total Vendido no Mês</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {formatBRL(resumo.total_mes)}
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              {resumo.qtd_vendas_mes} vendas no mês atual
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="text-xs font-medium text-slate-500">Total Histórico Vendido</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
              {formatBRL(resumo.total_historico)}
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              {resumo.qtd_vendas} vendas · {resumo.qtd_produtos_vendidos} produtos
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="text-xs font-medium text-slate-500">Comissão Pendente</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
              {formatBRL(resumo.comissao_pendente)}
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              Acumulada total: {formatBRL(resumo.comissao_acumulada)}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="text-xs font-medium text-slate-500">Comissão Já Paga</div>
            <div className="text-2xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-1">
              {formatBRL(resumo.comissao_paga)}
            </div>
            <div className="text-xs text-slate-500 mt-1.5">
              Estornada: {formatBRL(resumo.comissao_estornada)}
            </div>
          </div>
        </div>

        {/* Performance chart + Payments received */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Desempenho Diário de Vendas
            </h2>
            <MiniBarChart
              data={(vendasPorDia || []).map((d: any) => ({
                label: d.dia,
                sublabel: `${d.qtd} vendas`,
                value: Number(d.total_vendas),
              }))}
              colorClass="bg-emerald-600 dark:bg-emerald-500"
              formatValue={(v) => formatBRL(v)}
              emptyText="Nenhuma venda registrada ainda para este vendedor."
            />
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Pagamentos de Comissão Recebidos
            </h2>
            {pagamentosRecebidos.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Nenhum pagamento de comissão quitado até o momento.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {pagamentosRecebidos.map((p: ComissaoPagamento) => (
                  <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {p.observacao || 'Quitação de comissões'}
                      </div>
                      <div className="text-slate-500">
                        {formatDateTime(p.pago_em)} · Resp: {p.responsavel_nome}
                      </div>
                    </div>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {formatBRL(p.valor_total)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Historico de Vendas & Comissões */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Histórico de Vendas
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">Venda</th>
                    <th className="px-4 py-2.5">Data</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                    <th className="px-4 py-2.5 text-right">Comissão</th>
                    <th className="px-4 py-2.5 text-right">Nota Fiscal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {historicoVendas.map((vd: Venda) => (
                    <tr key={vd.id}>
                      <td className="px-4 py-2.5 font-mono font-semibold">
                        {vd.numero_venda}
                        {vd.status === 'CANCELADA' && (
                          <span className="ml-1.5 text-red-600">(Cancelada)</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">{formatDateTime(vd.criado_em)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-semibold">
                        {formatBRL(vd.total_liquido)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatBRL(vd.comissao_venda)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            onClick={() => openReceipt(vd.id)}
                            className="text-blue-600 dark:text-blue-400 hover:underline font-medium"
                          >
                            Ver Nota
                          </button>
                          <button
                            onClick={() => downloadReceiptPdfById(vd.id)}
                            className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 hover:underline font-medium"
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
              {historicoVendas.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">Sem vendas registradas.</div>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Detalhamento de Comissões por Produto
              </h2>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5">Produto / Venda</th>
                    <th className="px-4 py-2.5 text-right">Base Líquida</th>
                    <th className="px-4 py-2.5 text-right">Taxa</th>
                    <th className="px-4 py-2.5 text-right">Comissão</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {historicoComissoes.map((c: Comissao) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {c.nome_produto_snapshot} ({c.quantidade}x)
                        </div>
                        <div className="font-mono text-slate-500">{c.numero_venda}</div>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {formatBRL(c.valor_base)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {Number(c.percentual_aplicado).toFixed(2)}%
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums font-bold">
                        {formatBRL(c.valor_comissao)}
                      </td>
                      <td className="px-4 py-2.5 font-semibold">
                        <span
                          className={
                            c.status === 'PAGA'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : c.status === 'ESTORNADA'
                              ? 'text-red-600 dark:text-red-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {c.status === 'PAGA'
                            ? 'Paga'
                            : c.status === 'ESTORNADA'
                            ? 'Estornada'
                            : 'Pendente'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {historicoComissoes.length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  Sem comissões calculadas ainda.
                </div>
              )}
            </div>
          </div>
        </div>

        <ReceiptModal receipt={receiptModal} onClose={() => setReceiptModal(null)} />
      </div>
    );
  }

  // ADMIN VIEW
  const navAdmin: Array<{ id: AdminTab; label: string; icon: any }> = [
    { id: 'equipe', label: 'Vendedores', icon: Users },
    { id: 'admins', label: 'Administradores', icon: ShieldCheck },
    { id: 'comissoes', label: 'Comissões & Pagamentos', icon: Wallet },
    { id: 'geral', label: 'Relatório Geral & Vendas', icon: BarChart3 },
  ];

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      <aside className="lg:w-60 shrink-0">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-1">
          <div className="px-3 py-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            Plataforma 2 · Vendedores
          </div>
          <nav className="flex lg:flex-col gap-1 overflow-x-auto pb-1 lg:pb-0">
            {navAdmin.map((item) => {
              const Icon = item.icon;
              const active = adminTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setAdminTab(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-emerald-600 text-white'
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

      <div className="flex-1 min-w-0 space-y-6">
        {adminTab === 'equipe' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Gestão de Vendedores
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Cadastre funcionários, defina o percentual de comissão (padrão 3%) e acompanhe resultados.
                </p>
              </div>
              <button
                onClick={openNewSeller}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Novo Vendedor
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {vendedores.map((v) => (
                <div
                  key={v.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-slate-900 dark:text-slate-100">
                          {v.nome_completo}
                        </h3>
                        <div className="text-xs text-slate-500 font-mono">
                          @{v.usuario} · CPF {formatCPF(v.cpf)}
                        </div>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          v.status === 'ATIVO'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {v.status === 'ATIVO' ? 'Ativo' : 'Bloqueado'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400 pt-1 space-y-0.5">
                      <div>
                        Comissão configurada:{' '}
                        <strong className="font-mono">{Number(v.percentual_comissao).toFixed(2)}%</strong>
                      </div>
                      {Boolean(v.pode_gerenciar_estoque) && (
                        <div className="text-blue-700 dark:text-blue-400 font-medium">
                          Autorizado a gerenciar estoque
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 dark:divide-slate-800 dark:border-slate-800 text-xs">
                    <div>
                      <div className="text-slate-500">Total Vendido</div>
                      <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                        {formatBRL(v.total_vendido)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Vendas</div>
                      <div className="font-mono font-bold text-sm text-slate-900 dark:text-slate-100 tabular-nums">
                        {v.qtd_vendas || 0}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Comissão Pendente</div>
                      <div className="font-mono font-bold text-sm text-amber-600 dark:text-amber-400 tabular-nums">
                        {formatBRL(v.comissao_pendente)}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Comissão Paga</div>
                      <div className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400 tabular-nums">
                        {formatBRL(v.comissao_paga)}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => setSelectedSellerId(v.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Painel
                    </button>
                    {Number(v.comissao_pendente || 0) > 0 && (
                      <button
                        onClick={() => {
                          setPayModalSeller(v);
                          setPayObs(`Quitação de comissões - ${v.nome_completo}`);
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        Pagar
                      </button>
                    )}
                    <button
                      onClick={() => openEditSeller(v)}
                      className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      title="Editar vendedor"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => handleToggleSellerStatus(v)}
                      className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                      title={v.status === 'ATIVO' ? 'Bloquear vendedor' : 'Reativar vendedor'}
                    >
                      {v.status === 'ATIVO' ? (
                        <ShieldBan className="w-3.5 h-3.5 text-red-600" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      )}
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {vendedores.length === 0 && !loading && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <Users className="w-8 h-8 text-emerald-600 mx-auto" />
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Nenhum vendedor cadastrado ainda
                </div>
                <p className="text-xs text-slate-500 max-w-md mx-auto">
                  Cadastre seus vendedores para que eles possam fazer login no Caixa / PDV, abrir caixas individuais e acumular comissões automaticamente.
                </p>
                <button
                  onClick={openNewSeller}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  <Plus className="w-4 h-4" />
                  Cadastrar Primeiro Vendedor
                </button>
              </div>
            )}
          </>
        )}

        {adminTab === 'admins' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                  Acessos de Administrador
                </h1>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Gerencie contas com acesso administrativo completo às três plataformas.
                </p>
              </div>
              <button
                onClick={openNewAdmin}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Novo Administrador
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {admins.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between space-y-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="font-bold text-slate-900 dark:text-slate-100">{a.nome}</h3>
                        <div className="text-xs text-slate-500 font-mono">@{a.usuario}</div>
                      </div>
                      <span
                        className={`text-xs font-semibold ${
                          a.ativo
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {a.ativo ? 'Ativo' : 'Inativo'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 pt-1">
                      Criado em {formatDateTime(a.criado_em)}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      onClick={() => openEditAdmin(a)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar / Senha
                    </button>
                    {a.id !== user.id && (
                      <button
                        onClick={() => handleToggleAdminAtivo(a)}
                        className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        title={a.ativo ? 'Desativar administrador' : 'Reativar administrador'}
                      >
                        {a.ativo ? (
                          <ShieldBan className="w-3.5 h-3.5 text-red-600" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                        )}
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {adminTab === 'comissoes' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Comissões e Pagamentos
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Controle de comissões geradas, pendentes, quitadas e estornadas.
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Histórico de Pagamentos Efetuados
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-3">Data</th>
                      <th className="px-4 py-3">Vendedor</th>
                      <th className="px-4 py-3">Itens Quitados</th>
                      <th className="px-4 py-3">Observação</th>
                      <th className="px-4 py-3">Responsável</th>
                      <th className="px-4 py-3 text-right">Valor Pago</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {pagamentosComissao.map((p) => (
                      <tr key={p.id}>
                        <td className="px-4 py-3 font-mono">{formatDateTime(p.pago_em)}</td>
                        <td className="px-4 py-3 font-semibold">{p.vendedor_nome}</td>
                        <td className="px-4 py-3 font-mono">{p.qtd_itens_quitados} registros</td>
                        <td className="px-4 py-3 text-slate-500">{p.observacao}</td>
                        <td className="px-4 py-3">{p.responsavel_nome}</td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {formatBRL(p.valor_total)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {pagamentosComissao.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Nenhum pagamento de comissão registrado.
                  </div>
                )}
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Todas as Comissões por Item Vendido
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-3">Venda</th>
                      <th className="px-4 py-3">Vendedor</th>
                      <th className="px-4 py-3">Produto</th>
                      <th className="px-4 py-3 text-right">Base</th>
                      <th className="px-4 py-3 text-right">% Aplicado</th>
                      <th className="px-4 py-3 text-right">Comissão</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {comissoes.map((c) => (
                      <tr key={c.id}>
                        <td className="px-4 py-2.5 font-mono">{c.numero_venda}</td>
                        <td className="px-4 py-2.5 font-medium">{c.vendedor_nome}</td>
                        <td className="px-4 py-2.5">
                          {c.nome_produto_snapshot} ({c.quantidade}x)
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {formatBRL(c.valor_base)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                          {Number(c.percentual_aplicado).toFixed(2)}%
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                          {formatBRL(c.valor_comissao)}
                        </td>
                        <td className="px-4 py-2.5 font-semibold">
                          <span
                            className={
                              c.status === 'PAGA'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : c.status === 'ESTORNADA'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }
                          >
                            {c.status === 'PAGA'
                              ? 'Paga'
                              : c.status === 'ESTORNADA'
                              ? 'Estornada'
                              : 'Pendente'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {comissoes.length === 0 && (
                  <div className="p-6 text-center text-xs text-slate-500">
                    Sem comissões registradas.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {adminTab === 'geral' && relatorioGeral && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
                Relatório Geral e Vendas da Loja
              </h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Faturamento bruto líquido separado de comissões geradas, pagas e cancelamentos.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="text-xs font-medium text-slate-500">Faturamento da Loja</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {formatBRL(relatorioGeral.faturamento.faturamento_total)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {relatorioGeral.faturamento.vendas_concluidas} vendas válidas
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="text-xs font-medium text-slate-500">Comissões Geradas</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                  {formatBRL(relatorioGeral.comissoes.total_geradas)}
                </div>
                <div className="text-xs text-slate-500 mt-1">Base líquida após descontos</div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="text-xs font-medium text-slate-500">Comissões Pendentes</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-1">
                  {formatBRL(relatorioGeral.comissoes.total_pendentes)}
                </div>
                <div className="text-xs text-slate-500 mt-1">A pagar aos vendedores</div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                <div className="text-xs font-medium text-slate-500">Comissões Já Pagas</div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
                  {formatBRL(relatorioGeral.comissoes.total_pagas)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {relatorioGeral.faturamento.vendas_canceladas} vendas canceladas
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Ranking de Vendedores
                </h2>
                <MiniBarChart
                  data={vendedores.map((v) => ({
                    label: v.nome_completo,
                    sublabel: `${v.qtd_vendas || 0} vendas`,
                    value: Number(v.total_vendido || 0),
                  }))}
                  colorClass="bg-emerald-600 dark:bg-emerald-500"
                  formatValue={(v) => formatBRL(v)}
                />
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Receita por Forma de Pagamento
                </h2>
                <MiniBarChart
                  data={(relatorioGeral.formasPagamento || []).map((f: any) => ({
                    label: f.forma,
                    value: Number(f.total),
                  }))}
                  colorClass="bg-slate-800 dark:bg-slate-400"
                  formatValue={(v) => formatBRL(v)}
                />
              </div>
            </div>

            {/* All Sales Table with Cancel/Return action */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
                <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  Todas as Vendas Realizadas (Com Estorno/Cancelamento)
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-3">Número</th>
                      <th className="px-4 py-3">Data / Hora</th>
                      <th className="px-4 py-3">Vendedor</th>
                      <th className="px-4 py-3">Pagamento</th>
                      <th className="px-4 py-3 text-right">Total</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {todasVendas.map((vd) => (
                      <tr key={vd.id}>
                        <td className="px-4 py-2.5 font-mono font-semibold">{vd.numero_venda}</td>
                        <td className="px-4 py-2.5 text-slate-500">{formatDateTime(vd.criado_em)}</td>
                        <td className="px-4 py-2.5">{vd.vendedor_nome}</td>
                        <td className="px-4 py-2.5 font-mono">{vd.formas_pagamento || '—'}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">
                          {formatBRL(vd.total_liquido)}
                        </td>
                        <td className="px-4 py-2.5 font-semibold">
                          <span
                            className={
                              vd.status === 'CONCLUIDA'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {vd.status === 'CONCLUIDA' ? 'Concluída' : 'Cancelada'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right space-x-2 whitespace-nowrap">
                          <button
                            onClick={() => openReceipt(vd.id)}
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:underline font-medium"
                          >
                            <Receipt className="w-3.5 h-3.5" /> Nota Fiscal
                          </button>
                          <button
                            onClick={() => downloadReceiptPdfById(vd.id)}
                            className="inline-flex items-center gap-1 text-orange-600 dark:text-orange-400 hover:underline font-medium"
                            title="Baixar nota fiscal em PDF"
                          >
                            <Download className="w-3.5 h-3.5" /> PDF
                          </button>
                          {vd.status === 'CONCLUIDA' && (
                            <button
                              onClick={() => {
                                setCancelSaleTarget(vd);
                                setCancelReason('');
                              }}
                              className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline font-medium"
                            >
                              <Ban className="w-3.5 h-3.5" /> Cancelar
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create/Edit Seller Modal */}
      {sellerModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingSeller ? 'Editar Vendedor' : 'Cadastrar Vendedor'}
              </h3>
              <button
                onClick={() => setSellerModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveSeller} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Nome Completo</label>
                <input
                  type="text"
                  required
                  value={formSeller.nome_completo}
                  onChange={(e) => setFormSeller({ ...formSeller, nome_completo: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">CPF (11 dígitos)</label>
                  <input
                    type="text"
                    required
                    value={formSeller.cpf}
                    onChange={(e) => setFormSeller({ ...formSeller, cpf: e.target.value })}
                    placeholder="000.000.000-00"
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Comissão (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={100}
                    required
                    value={formSeller.percentual_comissao}
                    onChange={(e) =>
                      setFormSeller({ ...formSeller, percentual_comissao: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Usuário de Login</label>
                  <input
                    type="text"
                    required
                    value={formSeller.usuario}
                    onChange={(e) => setFormSeller({ ...formSeller, usuario: e.target.value })}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">
                    {editingSeller ? 'Nova Senha (opcional)' : 'Senha'}
                  </label>
                  <input
                    type="password"
                    required={!editingSeller}
                    minLength={4}
                    value={formSeller.senha}
                    onChange={(e) => setFormSeller({ ...formSeller, senha: e.target.value })}
                    placeholder={editingSeller ? 'Manter atual' : 'Mín. 4 caracteres'}
                    className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
                <input
                  type="checkbox"
                  checked={formSeller.pode_gerenciar_estoque}
                  onChange={(e) =>
                    setFormSeller({ ...formSeller, pode_gerenciar_estoque: e.target.checked })
                  }
                  className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                  Permitir acesso à Plataforma de Estoque (poderá cadastrar produtos e movimentar entradas/saídas, sem alterar comissões nem cadastrar funcionários).
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setSellerModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pay Commission Modal */}
      {payModalSeller && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-slate-900 dark:text-slate-100">
                Registrar Pagamento de Comissão
              </h3>
              <button onClick={() => setPayModalSeller(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handlePayCommissions} className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900">
                <div className="text-xs text-emerald-800 dark:text-emerald-300">
                  Vendedor: <strong>{payModalSeller.nome_completo}</strong>
                </div>
                <div className="text-2xl font-bold font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                  {formatBRL(payModalSeller.comissao_pendente)}
                </div>
                <div className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
                  Todas as comissões pendentes serão marcadas como quitadas.
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Observação / Referência</label>
                <input
                  type="text"
                  required
                  value={payObs}
                  onChange={(e) => setPayObs(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPayModalSeller(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  Confirmar Quitação
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cancel/Return Sale Modal */}
      {cancelSaleTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="font-bold text-red-700 dark:text-red-400">
                Estornar Venda {cancelSaleTarget.numero_venda}
              </h3>
              <button onClick={() => setCancelSaleTarget(null)}>
                <X className="w-4 h-4 text-slate-500" />
              </button>
            </div>
            <form onSubmit={handleCancelSale} className="p-6 space-y-4">
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                O estorno devolve os itens ao estoque, estorna as comissões geradas e lança uma movimentação de estorno no caixa correspondente sem apagar o histórico.
              </p>
              <div>
                <label className="block text-xs font-semibold mb-1">Tipo</label>
                <select
                  value={cancelType}
                  onChange={(e) => setCancelType(e.target.value as any)}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  <option value="CANCELAMENTO">Cancelamento de Venda</option>
                  <option value="DEVOLUCAO">Devolução de Cliente</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Motivo (Obrigatório)</label>
                <textarea
                  rows={3}
                  required
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Informe o motivo do cancelamento ou devolução..."
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCancelSaleTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm"
                >
                  Voltar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold"
                >
                  Confirmar Estorno
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create/Edit Admin Modal */}
      {adminModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {editingAdmin ? 'Editar Administrador' : 'Novo Administrador'}
              </h3>
              <button
                onClick={() => setAdminModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAdmin} className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-semibold mb-1">Nome</label>
                <input
                  type="text"
                  required
                  value={formAdmin.nome}
                  onChange={(e) => setFormAdmin({ ...formAdmin, nome: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Usuário de Login</label>
                <input
                  type="text"
                  required
                  value={formAdmin.usuario}
                  onChange={(e) => setFormAdmin({ ...formAdmin, usuario: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">
                  {editingAdmin ? 'Nova Senha (opcional)' : 'Senha'}
                </label>
                <input
                  type="password"
                  required={!editingAdmin}
                  minLength={4}
                  value={formAdmin.senha}
                  onChange={(e) => setFormAdmin({ ...formAdmin, senha: e.target.value })}
                  placeholder={editingAdmin ? 'Manter atual' : 'Mín. 4 caracteres'}
                  className="w-full px-3 py-2 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setAdminModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  Salvar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ReceiptModal receipt={receiptModal} onClose={() => setReceiptModal(null)} />
    </div>
  );
}
