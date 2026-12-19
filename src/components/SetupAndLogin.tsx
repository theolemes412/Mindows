import { useState } from 'react';
import { ShieldCheck, Lock, User, Store, Package, Users, ShoppingCart, ArrowLeft } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { AuthUser, PlatformRoute } from '../types';

export function InitialSetupView({
  defaultStoreName,
  onSuccess,
}: {
  defaultStoreName: string;
  onSuccess: (user: AuthUser, storeName: string) => void;
}) {
  const [nomeLoja, setNomeLoja] = useState(defaultStoreName || 'ElectroTech Comércio de Eletrônicos');
  const [nome, setNome] = useState('Administrador');
  const [usuario, setUsuario] = useState('admin');
  const [senha, setSenha] = useState('');
  const [incluirCatalogo, setIncluirCatalogo] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser; storeName: string }>('/api/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({
          nome_loja: nomeLoja,
          nome,
          usuario,
          senha,
          incluir_catalogo_inicial: incluirCatalogo,
        }),
      });
      onSuccess(res.user, res.storeName);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
            <ShieldCheck className="w-4 h-4" />
            <span>Configuração Inicial do Sistema</span>
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Criar Conta do Administrador
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
            Configure o nome da loja e defina a senha do primeiro administrador para liberar o acesso às três plataformas integradas.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Nome da Loja
            </label>
            <div className="relative">
              <Store className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                value={nomeLoja}
                onChange={(e) => setNomeLoja(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Nome Completo
              </label>
              <input
                type="text"
                required
                value={nome}
                onChange={(e) => setNome(e.target.value)}
                className="w-full px-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                Usuário de Acesso
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={usuario}
                  onChange={(e) => setUsuario(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Senha do Administrador (mínimo 6 caracteres)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={6}
                placeholder="Digite sua senha de administrador"
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer">
            <input
              type="checkbox"
              checked={incluirCatalogo}
              onChange={(e) => setIncluirCatalogo(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
            />
            <span className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              Incluir 4 categorias e 6 produtos eletrônicos iniciais com QR Codes de referência para testar o sistema imediatamente.
            </span>
          </label>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold transition-colors"
          >
            {loading ? 'Configurando banco de dados...' : 'Concluir Configuração e Acessar'}
          </button>
        </form>
      </div>
    </div>
  );
}

export function PlatformLoginView({
  platform,
  storeName,
  onLogin,
  onBackToHub,
}: {
  platform: PlatformRoute;
  storeName: string;
  onLogin: (user: AuthUser, storeName: string) => void;
  onBackToHub?: () => void;
}) {
  const [usuario, setUsuario] = useState('');
  const [senha, setSenha] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const meta =
    platform === 'estoque'
      ? {
          title: 'Plataforma 1 · Estoque e Produtos',
          subtitle: 'Acesso para administradores e funcionários autorizados ao gerenciamento de estoque.',
          icon: Package,
          btnClass: 'bg-blue-600 hover:bg-blue-700 focus:ring-blue-600',
          iconClass: 'text-blue-600 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-400',
        }
      : platform === 'vendedores'
      ? {
          title: 'Plataforma 2 · Vendedores e Comissões',
          subtitle: 'Painel individual do vendedor ou gestão administrativa de comissões.',
          icon: Users,
          btnClass: 'bg-emerald-600 hover:bg-emerald-700 focus:ring-emerald-600',
          iconClass: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-400',
        }
      : {
          title: 'Plataforma 3 · Caixa Eletrônico e PDV',
          subtitle: 'Entre com seu usuário de vendedor para abrir seu caixa e registrar vendas.',
          icon: ShoppingCart,
          btnClass: 'bg-orange-600 hover:bg-orange-700 focus:ring-orange-600',
          iconClass: 'text-orange-600 bg-orange-50 dark:bg-orange-950/60 dark:text-orange-400',
        };

  const Icon = meta.icon;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiFetch<{ user: AuthUser; storeName: string }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ usuario, senha, plataforma: platform }),
      });
      onLogin(res.user, res.storeName);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-slate-50 dark:bg-slate-950">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 shadow-sm space-y-6">
        {onBackToHub && (
          <button
            type="button"
            onClick={onBackToHub}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Voltar à seleção de plataformas
          </button>
        )}

        <div className="space-y-2">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${meta.iconClass}`}>
            <Icon className="w-5 h-5" />
          </div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">{storeName}</div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">{meta.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">{meta.subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Usuário
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                required
                autoFocus
                value={usuario}
                onChange={(e) => setUsuario(e.target.value)}
                placeholder="Digite seu usuário"
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
              Senha
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                placeholder="Digite sua senha"
                className="w-full pl-9 pr-3 py-2.5 text-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:focus:ring-slate-400"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className={`w-full py-3 px-4 rounded-xl text-white text-sm font-semibold transition-colors focus:outline-none focus:ring-2 ${meta.btnClass}`}
          >
            {loading ? 'Autenticando...' : 'Entrar na Plataforma'}
          </button>
        </form>
      </div>
    </div>
  );
}
