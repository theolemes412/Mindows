import { useCallback, useEffect, useState } from 'react';
import {
  Package,
  Users,
  ShoppingCart,
  LogOut,
  Moon,
  Sun,
  ArrowRight,
  Store,
} from 'lucide-react';
import { apiFetch } from './lib/api';
import type { AuthUser, PlatformRoute } from './types';
import { ToastContainer, type ToastItem } from './components/Toast';
import { InitialSetupView, PlatformLoginView } from './components/SetupAndLogin';
import { EstoquePlatform } from './platforms/EstoquePlatform';
import { VendedoresPlatform } from './platforms/VendedoresPlatform';
import { PdvPlatform } from './platforms/PdvPlatform';

function routeFromPathname(pathname: string): PlatformRoute {
  if (pathname.startsWith('/estoque')) return 'estoque';
  if (pathname.startsWith('/vendedores')) return 'vendedores';
  if (pathname.startsWith('/caixa')) return 'caixa';
  return 'hub';
}

export default function App() {
  const [route, setRoute] = useState<PlatformRoute>(() =>
    routeFromPathname(window.location.pathname)
  );
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [storeName, setStoreName] = useState('ElectroTech Comércio de Eletrônicos');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [darkMode, setDarkMode] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = crypto.randomUUID();
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  function navigateTo(next: PlatformRoute) {
    setRoute(next);
    const targetUrl = next === 'hub' ? '/' : `/${next}`;
    if (window.location.pathname !== targetUrl) {
      window.history.pushState({}, '', targetUrl);
    }
  }

  useEffect(() => {
    const onPop = () => setRoute(routeFromPathname(window.location.pathname));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  useEffect(() => {
    async function init() {
      try {
        const [boot, me] = await Promise.all([
          apiFetch<{ needsSetup: boolean; storeName: string }>('/api/auth/bootstrap-status'),
          apiFetch<{ user: AuthUser | null; storeName: string }>('/api/auth/me'),
        ]);
        setNeedsSetup(boot.needsSetup);
        setStoreName(me.storeName || boot.storeName);
        setUser(me.user);
      } catch (err: any) {
        notify('error', err.message);
      } finally {
        setLoadingAuth(false);
      }
    }
    init();
  }, [notify]);

  async function handleLogout() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      setUser(null);
      notify('info', 'Sessão encerrada.');
    } catch (err: any) {
      notify('error', err.message);
    }
  }

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-500">
        Carregando sistema comercial...
      </div>
    );
  }

  if (needsSetup) {
    return (
      <>
        <InitialSetupView
          defaultStoreName={storeName}
          onSuccess={(createdUser, name) => {
            setUser(createdUser);
            setStoreName(name);
            setNeedsSetup(false);
            notify('success', 'Sistema configurado com sucesso!');
          }}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
        />
      </>
    );
  }

  // If user is on a specific platform route and not logged in -> show platform login
  if (route !== 'hub' && !user) {
    return (
      <>
        <PlatformLoginView
          platform={route}
          storeName={storeName}
          onLogin={(u, s) => {
            setUser(u);
            setStoreName(s);
          }}
          onBackToHub={() => navigateTo('hub')}
        />
        <ToastContainer
          toasts={toasts}
          onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
        />
      </>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar Contract: Brand wordmark — Nav links — 1 primary action */}
      <header className="sticky top-0 z-30 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            onClick={() => navigateTo('hub')}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 text-left"
          >
            {storeName}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <button
              onClick={() => navigateTo('estoque')}
              className={`hover:text-blue-600 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0 ${
                route === 'estoque' ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
              }`}
            >
              Estoque
            </button>
            <button
              onClick={() => navigateTo('vendedores')}
              className={`hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0 ${
                route === 'vendedores' ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : ''
              }`}
            >
              Vendedores
            </button>
            <button
              onClick={() => navigateTo('caixa')}
              className={`hover:text-orange-600 dark:hover:text-orange-400 transition-colors whitespace-nowrap shrink-0 ${
                route === 'caixa' ? 'text-orange-600 dark:text-orange-400 font-semibold' : ''
              }`}
            >
              Caixa / PDV
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => setDarkMode(!darkMode)}
              className="p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Alternar tema claro/escuro"
              title="Alternar modo escuro"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                  {user.nome} ·{' '}
                  {user.papel === 'ADMIN'
                    ? 'Admin'
                    : user.pode_gerenciar_estoque
                    ? 'Vendedor · Estoque'
                    : 'Vendedor'}
                </span>
                <button
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sair
                </button>
              </div>
            ) : (
              <button
                onClick={() => navigateTo('caixa')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-orange-600 hover:bg-orange-700 text-white text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                Entrar no Caixa
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="md:hidden flex items-center gap-2 overflow-x-auto pb-4 mb-2 no-print">
          <button
            onClick={() => navigateTo('hub')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border ${
              route === 'hub'
                ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
            }`}
          >
            Início
          </button>
          <button
            onClick={() => navigateTo('estoque')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border ${
              route === 'estoque'
                ? 'bg-blue-600 text-white border-blue-600'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
            }`}
          >
            Estoque
          </button>
          <button
            onClick={() => navigateTo('vendedores')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border ${
              route === 'vendedores'
                ? 'bg-emerald-600 text-white border-emerald-600'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
            }`}
          >
            Vendedores
          </button>
          <button
            onClick={() => navigateTo('caixa')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border ${
              route === 'caixa'
                ? 'bg-orange-600 text-white border-orange-600'
                : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
            }`}
          >
            Caixa / PDV
          </button>
        </div>
        {route === 'hub' && (
          <div className="space-y-8">
            <div className="max-w-3xl space-y-3">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                <Store className="w-4 h-4" />
                <span>Sistema Comercial Integrado · 3 Plataformas</span>
              </div>
              <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
                Gestão unificada de estoque, comissões e frente de caixa
              </h1>
              <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed">
                Selecione uma das três plataformas integradas abaixo para controlar o catálogo por QR Code, gerenciar vendedores e comissões ou operar o caixa e emitir notas fiscais de venda.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Card 1: Estoque */}
              <button
                onClick={() => navigateTo('estoque')}
                className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 hover:border-blue-500 transition-colors"
              >
                <div className="w-12 h-12 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
                  <Package className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-blue-700 dark:text-blue-400">
                    /estoque · Identidade Azul
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    Plataforma 1 · Estoque
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Cadastro de produtos com QR Code exato, entrada via câmera, baixas manuais, alertas e histórico completo.
                  </p>
                </div>
                <div className="pt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 group-hover:translate-x-0.5 transition-transform">
                  Acessar Estoque <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>

              {/* Card 2: Vendedores */}
              <button
                onClick={() => navigateTo('vendedores')}
                className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 hover:border-emerald-500 transition-colors"
              >
                <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Users className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    /vendedores · Identidade Verde
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    Plataforma 2 · Vendedores
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Cadastro de equipe, comissão de 3% preservada na venda, painel individual isolado e quitação de pagamentos.
                  </p>
                </div>
                <div className="pt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 group-hover:translate-x-0.5 transition-transform">
                  Acessar Vendedores <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>

              {/* Card 3: Caixa / PDV */}
              <button
                onClick={() => navigateTo('caixa')}
                className="group text-left rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 hover:border-orange-500 transition-colors"
              >
                <div className="w-12 h-12 rounded-xl bg-orange-50 dark:bg-orange-950/60 text-orange-600 dark:text-orange-400 flex items-center justify-center">
                  <ShoppingCart className="w-6 h-6" />
                </div>
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-orange-600 dark:text-orange-400">
                    /caixa · Azul-Escuro & Laranja
                  </div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                    Plataforma 3 · Caixa / PDV
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    Abertura individual, leitor QR contínuo, pagamento dividido, nota fiscal imprimível e fechamento com conferência.
                  </p>
                </div>
                <div className="pt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-orange-600 dark:text-orange-400 group-hover:translate-x-0.5 transition-transform">
                  Acessar Caixa / PDV <ArrowRight className="w-3.5 h-3.5" />
                </div>
              </button>
            </div>
          </div>
        )}

        {route === 'estoque' && user && <EstoquePlatform user={user} notify={notify} />}
        {route === 'vendedores' && user && <VendedoresPlatform user={user} notify={notify} />}
        {route === 'caixa' && user && <PdvPlatform user={user} notify={notify} />}
      </main>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((x) => x.id !== id))}
      />
    </div>
  );
}
