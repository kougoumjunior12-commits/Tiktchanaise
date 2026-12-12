import { useCallback, useEffect, useState } from 'react';
import {
  Banknote,
  Calculator,
  CheckCircle2,
  CreditCard,
  Lock,
  Percent,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/apiRequest';
import type {
  DirectorUser,
  PaymentProvider,
  YamaAuthorityLogRecord,
  YamaAuthorityRole,
  YamaAuthorityUserRecord,
  YamaCommissionLedgerEntry,
  YamaPaymentRecord,
  YamaSellerCommission,
  YamaSettingRecord,
} from '../types';

interface YamaDashboardResponse {
  success: boolean;
  userId: string;
  role: YamaAuthorityRole;
  authority: YamaAuthorityRole;
  permissions: string[];
  access: string;
  users?: YamaAuthorityUserRecord[];
  logs?: YamaAuthorityLogRecord[];
}

interface FinanceOverviewResponse {
  success: boolean;
  authority: DirectorUser['role'];
  permissions: {
    viewAll: boolean;
    manageOperations: boolean;
    manageSystem: boolean;
  };
  finance: {
    transactions: number;
    pendingOrders: number;
    totalSales: number;
    yamaCommissions: number;
    sellerEarnings: number;
    currency: 'MAD';
    globalRate: number;
    accountBalance: number;
    mode: string;
  };
  gateways: {
    aslan: { enabled: boolean };
    chari: { enabled: boolean };
  };
  sellerCommissions: YamaSellerCommission[];
  payments: YamaPaymentRecord[];
  ledger: YamaCommissionLedgerEntry[];
}

interface FinancePaymentsPanelProps {
  currentUser: DirectorUser | null;
}

export function FinancePaymentsPanel({ currentUser }: FinancePaymentsPanelProps) {
  const [overview, setOverview] = useState<FinanceOverviewResponse | null>(null);
  const [authorityInfo, setAuthorityInfo] = useState<YamaDashboardResponse | null>(null);
  const [yamaSettings, setYamaSettings] = useState<YamaSettingRecord[]>([]);
  const [savingSettingKey, setSavingSettingKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);

  // Global commission form (1..40%)
  const [rateInput, setRateInput] = useState('15');
  const [savingRate, setSavingRate] = useState(false);

  // Seller override commission form (0..40%)
  const [sellerOverrideId, setSellerOverrideId] = useState('');
  const [sellerOverrideRate, setSellerOverrideRate] = useState('12');
  const [savingSellerRate, setSavingSellerRate] = useState(false);

  // MAD Commission simulator
  const [simAmount, setSimAmount] = useState('1000');
  const [simRate, setSimRate] = useState('15');

  // Payment order creation
  const [orderSellerId, setOrderSellerId] = useState('vendeur-yama-01');
  const [orderAmount, setOrderAmount] = useState('1000');
  const [orderProvider, setOrderProvider] = useState<PaymentProvider>('aslan');
  const [creatingOrder, setCreatingOrder] = useState(false);
  const [startingOrderId, setStartingOrderId] = useState<string | null>(null);

  const loadFinance = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dashResult, overviewResult, settingsResult] = await Promise.allSettled([
        apiRequest<YamaDashboardResponse>('/api/yama/dashboard'),
        apiRequest<FinanceOverviewResponse>('/api/yama/finance/overview'),
        apiRequest<{ success: boolean; settings: YamaSettingRecord[] }>('/api/yama/settings'),
      ]);

      if (dashResult.status === 'fulfilled') {
        setAuthorityInfo(dashResult.value);
      } else {
        setAuthorityInfo(null);
      }

      if (settingsResult.status === 'fulfilled') {
        setYamaSettings(settingsResult.value.settings || []);
      } else {
        setYamaSettings([]);
      }

      if (overviewResult.status === 'fulfilled') {
        setOverview(overviewResult.value);
        setRateInput(String(overviewResult.value.finance.globalRate));
        setSimRate(String(overviewResult.value.finance.globalRate));
      } else {
        setOverview(null);
        setErrorMsg(
          overviewResult.reason instanceof Error
            ? overviewResult.reason.message
            : 'Accès refusé au tableau financier.'
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFinance();
  }, [loadFinance, currentUser?.role]);

  const handleSaveGlobalRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRate(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const data = await apiRequest<{ success: boolean; commission: number }>(
        '/api/payment/commission',
        {
          method: 'POST',
          body: JSON.stringify({ rate: Number(rateInput) }),
        }
      );
      setNoticeMsg(`Commission globale mise à jour à ${data.commission} %.`);
      await loadFinance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur mise à jour commission.');
    } finally {
      setSavingRate(false);
    }
  };

  const handleSaveSellerRate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellerOverrideId.trim()) return;
    setSavingSellerRate(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await apiRequest('/api/payment/seller-commission', {
        method: 'POST',
        body: JSON.stringify({
          sellerId: sellerOverrideId.trim(),
          rate: Number(sellerOverrideRate),
        }),
      });
      setNoticeMsg(
        `Commission spécifique (${sellerOverrideRate} %) enregistrée pour ${sellerOverrideId.trim()}.`
      );
      setSellerOverrideId('');
      await loadFinance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur commission vendeur.');
    } finally {
      setSavingSellerRate(false);
    }
  };

  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingOrder(true);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const data = await apiRequest<{
        success: boolean;
        orderId: string;
        amount: number;
        commission: number;
        sellerAmount: number;
        currency: string;
        message: string;
      }>('/api/payment/order', {
        method: 'POST',
        body: JSON.stringify({
          amount: Number(orderAmount),
          sellerId: orderSellerId.trim(),
          provider: orderProvider,
        }),
      });
      setNoticeMsg(
        `${data.message} (${data.amount} ${data.currency} → YAMA ${data.commission} ${data.currency} / Vendeur ${data.sellerAmount} ${data.currency})`
      );
      await loadFinance();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur création commande.');
    } finally {
      setCreatingOrder(false);
    }
  };

  const handleStartPayment = async (orderId: string) => {
    setStartingOrderId(orderId);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      await apiRequest('/api/payment/start', {
        method: 'POST',
        body: JSON.stringify({ orderId }),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Passerelle non initialisée.');
    } finally {
      setStartingOrderId(null);
    }
  };

  const handleTestAuthorityEndpoint = async (kind: 'director' | 'admin') => {
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      if (kind === 'director') {
        const res = await apiRequest<{ message: string; director: number }>(
          '/api/yama/director/operations',
          { method: 'POST', body: JSON.stringify({}) }
        );
        setNoticeMsg(`${res.message} (Directeur #${res.director})`);
      } else {
        const res = await apiRequest<{ message: string; authority: string }>(
          '/api/yama/admin/control'
        );
        setNoticeMsg(`${res.message} (${res.authority})`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Autorité insuffisante.');
    }
  };

  const handleTestPermissionRoute = async (
    route: 'finance' | 'payments' | 'technical'
  ) => {
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      if (route === 'finance') {
        const res = await apiRequest<{ authority: string; permission: string }>(
          '/api/yama/finance'
        );
        setNoticeMsg(`Accès accordé (${res.permission}) — rôle ${res.authority}.`);
      } else if (route === 'payments') {
        const res = await apiRequest<{ authority: string; message: string }>(
          '/api/yama/payments/manage',
          { method: 'POST', body: JSON.stringify({ action: 'verify' }) }
        );
        setNoticeMsg(`${res.message} (${res.authority})`);
      } else {
        const res = await apiRequest<{ authority: string; message: string }>(
          '/api/yama/technical/manage',
          { method: 'POST', body: JSON.stringify({ action: 'diagnostic' }) }
        );
        setNoticeMsg(`${res.message} (${res.authority})`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Autorisation refusée.');
    }
  };

  const handleChangeYamaRole = async (
    userId: string,
    yama_role: YamaAuthorityRole
  ) => {
    setUpdatingRoleId(userId);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{
        message: string;
        users: YamaAuthorityUserRecord[];
        logs: YamaAuthorityLogRecord[];
      }>('/api/yama/authority/manage', {
        method: 'POST',
        body: JSON.stringify({ userId, yama_role }),
      });
      setNoticeMsg(res.message);
      setAuthorityInfo((prev) =>
        prev ? { ...prev, users: res.users, logs: res.logs } : prev
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Autorisation refusée (authority.manage).');
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const handleSaveSetting = async (key: string, value: string) => {
    setSavingSettingKey(key);
    setErrorMsg(null);
    setNoticeMsg(null);
    try {
      const res = await apiRequest<{
        message: string;
        settings: YamaSettingRecord[];
      }>('/api/yama/settings', {
        method: 'PUT',
        body: JSON.stringify({ key, value }),
      });
      setYamaSettings(res.settings);
      setNoticeMsg(res.message);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Accès refusé (settings.manage).');
    } finally {
      setSavingSettingKey(null);
    }
  };

  // Safe local preview matching yamaCalculateCommission
  const simPreview = (() => {
    const amt = Number(simAmount);
    const pct = Number(simRate);
    const total = Math.round(amt * 100);
    if (!Number.isSafeInteger(total) || total <= 0 || !Number.isFinite(pct) || pct < 1 || pct > 40) {
      return null;
    }
    const comm = Math.round((total * pct) / 100);
    return {
      sale: (total / 100).toFixed(2),
      yamaCommission: (comm / 100).toFixed(2),
      sellerShare: ((total - comm) / 100).toFixed(2),
    };
  })();

  const canManageFinance =
    currentUser?.role === 'director' || currentUser?.role === 'admin';

  return (
    <div className="space-y-6">
      {/* Feedback Banners */}
      {errorMsg && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-red-500/10 border border-red-500/40 text-xs sm:text-sm text-red-200 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs underline text-red-300 hover:text-white shrink-0"
          >
            Fermer
          </button>
        </div>
      )}

      {noticeMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-xs sm:text-sm text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{noticeMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setNoticeMsg(null)}
            className="text-xs underline text-emerald-300 hover:text-white shrink-0"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Hiérarchie des autorités */}
      <section className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-400" />
            <h2 className="font-display text-base font-semibold text-slate-100">
              Hiérarchie des Autorités &amp; Moteur Financier (MAD)
            </h2>
          </div>
          {overview ? (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 font-mono">
                Autorité : {overview.authority}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                viewAll : {overview.permissions.viewAll ? 'oui' : 'non'}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                manageOperations : {overview.permissions.manageOperations ? 'oui' : 'non'}
              </span>
              <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 font-mono">
                manageSystem : {overview.permissions.manageSystem ? 'oui' : 'non'}
              </span>
              <span className="px-2 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300 font-mono">
                Mode : {overview.finance.mode}
              </span>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              {loading
                ? 'Chargement de l’aperçu financier…'
                : 'Accès bloqué (403) : réservé aux rôles Directeur ou Administrateur.'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleTestAuthorityEndpoint('director')}
            className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-amber-500/60 text-xs font-medium text-slate-200"
          >
            Tester Opérations Directeur
          </button>
          <button
            type="button"
            onClick={() => void handleTestAuthorityEndpoint('admin')}
            className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-sky-500/60 text-xs font-medium text-slate-200"
          >
            Tester Contrôle Admin
          </button>
          <button
            type="button"
            onClick={() => void loadFinance()}
            className="p-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-slate-300 hover:text-white"
            aria-label="Actualiser les finances"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </section>

      {overview && (
        <>
          {/* KPIs Financiers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-1">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Ventes encaissées</span>
                <Banknote className="w-4 h-4 text-sky-400" />
              </div>
              <div className="font-mono text-xl font-bold text-slate-100 tabular-nums">
                {overview.finance.totalSales.toFixed(2)} {overview.finance.currency}
              </div>
              <div className="text-[11px] text-slate-500">
                {overview.finance.transactions} payées · {overview.finance.pendingOrders} en attente
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-1">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Commissions YAMA</span>
                <Wallet className="w-4 h-4 text-amber-400" />
              </div>
              <div className="font-mono text-xl font-bold text-amber-400 tabular-nums">
                {overview.finance.yamaCommissions.toFixed(2)} {overview.finance.currency}
              </div>
              <div className="text-[11px] text-slate-500">
                Compte commission : {overview.finance.accountBalance.toFixed(2)} MAD
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-1">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Revenus Vendeurs</span>
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              </div>
              <div className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
                {overview.finance.sellerEarnings.toFixed(2)} {overview.finance.currency}
              </div>
              <div className="text-[11px] text-slate-500">
                Taux global actif : {overview.finance.globalRate} %
              </div>
            </div>

            <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-2">
              <div className="text-xs text-slate-400 flex items-center justify-between">
                <span>Passerelles officielles</span>
                <CreditCard className="w-4 h-4 text-slate-400" />
              </div>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300">ASLAN</span>
                <span
                  className={
                    overview.gateways.aslan.enabled ? 'text-emerald-400' : 'text-amber-300'
                  }
                >
                  {overview.gateways.aslan.enabled ? 'ACTIVÉE' : 'CONFIG REQUISE'}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-slate-300">CHARI MONEY</span>
                <span
                  className={
                    overview.gateways.chari.enabled ? 'text-emerald-400' : 'text-amber-300'
                  }
                >
                  {overview.gateways.chari.enabled ? 'ACTIVÉE' : 'CONFIG REQUISE'}
                </span>
              </div>
            </div>
          </div>

          {/* Commission Configuration + Simulator */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Global & Seller Commissions */}
            <div className="lg:col-span-6 space-y-4">
              <form
                onSubmit={(e) => void handleSaveGlobalRate(e)}
                className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                    <Percent className="w-4 h-4 text-amber-400" />
                    <span>Commission globale YAMA (1 à 40 %)</span>
                  </h3>
                  {!canManageFinance && (
                    <span className="text-[11px] font-mono text-amber-300 flex items-center gap-1">
                      <Lock className="w-3 h-3" /> Propriétaire ou Directeur requis
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <input
                    type="number"
                    min={1}
                    max={40}
                    step="0.5"
                    value={rateInput}
                    onChange={(e) => setRateInput(e.target.value)}
                    disabled={!canManageFinance || savingRate}
                    className="w-32 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-sm font-mono text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={!canManageFinance || savingRate}
                    className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold"
                  >
                    {savingRate ? 'Enregistrement…' : 'Appliquer le taux'}
                  </button>
                </div>
              </form>

              <form
                onSubmit={(e) => void handleSaveSellerRate(e)}
                className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3"
              >
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Tarif spécifique vendeur (`yama_seller_commissions`, 0 à 40 %)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={sellerOverrideId}
                    onChange={(e) => setSellerOverrideId(e.target.value)}
                    placeholder="ID vendeur (ex: vendeur-vip)"
                    disabled={!canManageFinance || savingSellerRate}
                    className="sm:col-span-2 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs font-mono text-slate-100"
                  />
                  <input
                    type="number"
                    min={0}
                    max={40}
                    step="0.5"
                    value={sellerOverrideRate}
                    onChange={(e) => setSellerOverrideRate(e.target.value)}
                    disabled={!canManageFinance || savingSellerRate}
                    className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs font-mono text-slate-100"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!canManageFinance || !sellerOverrideId.trim() || savingSellerRate}
                  className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-40 text-xs font-semibold text-slate-100"
                >
                  Enregistrer taux vendeur
                </button>

                {overview.sellerCommissions.length > 0 && (
                  <div className="pt-2 border-t border-slate-800 space-y-1.5">
                    {overview.sellerCommissions.map((sc) => (
                      <div
                        key={sc.seller_id}
                        className="flex items-center justify-between text-xs font-mono px-2.5 py-1.5 rounded bg-[#0B0F17] border border-slate-800"
                      >
                        <span className="text-slate-200">{sc.seller_id}</span>
                        <span className="text-amber-400">{sc.commission_rate} %</span>
                      </div>
                    ))}
                  </div>
                )}
              </form>
            </div>

            {/* MAD Calculator + Create Order */}
            <div className="lg:col-span-6 space-y-4">
              <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
                <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-sky-400" />
                  <span>Simulateur de commission (MAD)</span>
                </h3>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Montant vente (MAD)
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="1"
                      value={simAmount}
                      onChange={(e) => setSimAmount(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-sm font-mono text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-slate-400 block mb-1">
                      Commission (%)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={40}
                      step="0.5"
                      value={simRate}
                      onChange={(e) => setSimRate(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-sm font-mono text-slate-100"
                    />
                  </div>
                </div>
                {simPreview ? (
                  <div className="grid grid-cols-3 gap-2 pt-2 text-xs font-mono">
                    <div className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                      <div className="text-slate-500">Vente</div>
                      <div className="text-slate-100 font-bold">{simPreview.sale} MAD</div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                      <div className="text-slate-500">YAMA</div>
                      <div className="text-amber-400 font-bold">
                        {simPreview.yamaCommission} MAD
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800">
                      <div className="text-slate-500">Vendeur</div>
                      <div className="text-emerald-400 font-bold">
                        {simPreview.sellerShare} MAD
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-red-300">
                    Saisissez un montant positif et un taux entre 1 et 40 %.
                  </p>
                )}
              </div>

              <form
                onSubmit={(e) => void handleCreateOrder(e)}
                className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3"
              >
                <h3 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-amber-400" />
                  <span>Créer une commande en attente (`pending`)</span>
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={orderSellerId}
                    onChange={(e) => setOrderSellerId(e.target.value)}
                    placeholder="ID Vendeur"
                    className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs font-mono text-slate-100"
                  />
                  <input
                    type="number"
                    min={1}
                    step="0.01"
                    value={orderAmount}
                    onChange={(e) => setOrderAmount(e.target.value)}
                    placeholder="Montant MAD"
                    className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs font-mono text-slate-100"
                  />
                  <select
                    value={orderProvider}
                    onChange={(e) => setOrderProvider(e.target.value as PaymentProvider)}
                    className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs font-mono text-slate-100"
                  >
                    <option value="aslan">Aslan</option>
                    <option value="chari">Chari Money</option>
                  </select>
                </div>
                <button
                  type="submit"
                  disabled={creatingOrder || !orderSellerId.trim()}
                  className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold"
                >
                  {creatingOrder ? 'Enregistrement…' : 'Enregistrer commande (pending)'}
                </button>
              </form>
            </div>
          </div>

          {/* Orders & Ledger */}
          <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-100">
              Commandes &amp; Paiements (`yama_payments`)
            </h3>
            {overview.payments.length === 0 ? (
              <p className="text-xs text-slate-400">
                Aucune commande enregistrée pour le moment. Créez une commande test ci-dessus.
              </p>
            ) : (
              <div className="space-y-2.5">
                {overview.payments.map((p) => (
                  <div
                    key={p.id}
                    className="p-3.5 rounded-lg bg-[#0B0F17] border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                        <span className="text-amber-400 uppercase font-semibold">
                          {p.provider}
                        </span>
                        <span className="text-slate-400">Vendeur : {p.seller_id}</span>
                        <span className="px-2 py-0.5 rounded bg-slate-800 text-slate-300 uppercase text-[10px]">
                          {p.status}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-slate-200">
                        Total {(p.amount_cents / 100).toFixed(2)} {p.currency} · YAMA{' '}
                        <span className="text-amber-400">
                          {(p.commission_cents / 100).toFixed(2)} {p.currency}
                        </span>{' '}
                        ({p.rate}%) · Vendeur{' '}
                        <span className="text-emerald-400">
                          {(p.seller_cents / 100).toFixed(2)} {p.currency}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {p.id} · {new Date(p.created_at).toLocaleString('fr-FR')}
                      </div>
                    </div>

                    {p.status === 'pending' && (
                      <button
                        type="button"
                        disabled={startingOrderId === p.id}
                        onClick={() => void handleStartPayment(p.id)}
                        className="px-3.5 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-slate-100 flex items-center gap-1.5 shrink-0 self-start sm:self-auto"
                      >
                        <Play className="w-3.5 h-3.5 text-amber-400" />
                        <span>Initialiser paiement</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Commission Ledger */}
          <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
            <h3 className="font-display text-base font-semibold text-slate-100">
              Grand livre des commissions (`yama_commission_ledger`)
            </h3>
            {overview.ledger.length === 0 ? (
              <p className="text-xs text-slate-400">
                Aucune écriture comptable encaissée pour le moment. Les écritures sont enregistrées lors de la confirmation des paiements officiels.
              </p>
            ) : (
              <div className="space-y-2">
                {overview.ledger.map((entry) => (
                  <div
                    key={entry.id}
                    className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono"
                  >
                    <span className="text-slate-300">
                      #{entry.id} · {entry.seller_id} · {entry.order_id.slice(0, 8)}…
                    </span>
                    <span className="text-amber-400">
                      Vente {(entry.sale_cents / 100).toFixed(2)} {entry.currency} · Commission{' '}
                      {(entry.commission_cents / 100).toFixed(2)} {entry.currency} ({entry.rate}%)
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {/* Permissions granulaires & Autorités comptes utilisateurs */}
      {authorityInfo && (
        <section className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-semibold text-slate-100">
                Permissions Granulaires (`YAMA_ACCESS`) &amp; Comptes (`yama_role`)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Compte actif #{authorityInfo.userId} · Rôle YAMA :{' '}
                <span className="text-amber-400 font-mono font-semibold">
                  {authorityInfo.role}
                </span>{' '}
                ({authorityInfo.permissions.includes('*')
                  ? 'Accès intégral *'
                  : `${authorityInfo.permissions.length} permission(s)`})
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleTestPermissionRoute('finance')}
                className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-amber-500/60 text-xs font-mono text-slate-200"
              >
                finance.view
              </button>
              <button
                type="button"
                onClick={() => void handleTestPermissionRoute('payments')}
                className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-amber-500/60 text-xs font-mono text-slate-200"
              >
                payments.manage
              </button>
              <button
                type="button"
                onClick={() => void handleTestPermissionRoute('technical')}
                className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 hover:border-amber-500/60 text-xs font-mono text-slate-200"
              >
                technical.manage
              </button>
            </div>
          </div>

          {authorityInfo.users && authorityInfo.users.length > 0 && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">
                  Comptes liés (`users.yama_role` — modification réservée à `primary_admin`)
                </div>
                {authorityInfo.users.map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-100">
                        #{u.id} · {u.name}
                      </div>
                      <div className="text-[11px] font-mono text-slate-400">{u.email}</div>
                    </div>
                    <select
                      value={u.yama_role}
                      disabled={
                        updatingRoleId === u.id || authorityInfo.role !== 'primary_admin'
                      }
                      onChange={(e) =>
                        void handleChangeYamaRole(u.id, e.target.value as YamaAuthorityRole)
                      }
                      className="px-2.5 py-1.5 rounded bg-[#131A26] border border-slate-700 text-xs font-mono text-amber-300 disabled:opacity-60"
                    >
                      <option value="primary_admin">primary_admin</option>
                      <option value="director">director</option>
                      <option value="customer">customer</option>
                    </select>
                  </div>
                ))}
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-300">
                  Historique des autorités (`yama_authority_logs`)
                </div>
                {!authorityInfo.logs || authorityInfo.logs.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Aucun changement d&apos;autorité journalisé pour le moment.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {authorityInfo.logs.slice(0, 8).map((l) => (
                      <div
                        key={l.id}
                        className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-[11px] font-mono flex flex-wrap items-center justify-between gap-2"
                      >
                        <span className="text-slate-200">
                          User #{l.user_id} · {l.action}
                        </span>
                        <span className="text-slate-500">
                          par #{l.performed_by} ·{' '}
                          {new Date(l.created_at).toLocaleString('fr-FR')}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Navigation conditionnelle par rôle & Paramètres YAMA */}
          {(() => {
            const isOwner = authorityInfo.role === 'primary_admin';
            const isDir = authorityInfo.role === 'director';
            return (
              <div className="pt-4 border-t border-slate-800 space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-300">
                    Navigation dynamique selon le rôle (`data-yama-settings` / `data-yama-admin`)
                  </div>
                  <nav className="flex flex-wrap gap-2">
                    <span className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-slate-200">
                      Tableau de bord
                    </span>
                    <span
                      data-yama-settings=""
                      hidden={!(isOwner || isDir)}
                      className="px-3 py-1.5 rounded-lg bg-sky-500/10 border border-sky-500/40 text-xs text-sky-300"
                    >
                      Paramètres de l&apos;application
                    </span>
                    <span
                      data-yama-admin=""
                      hidden={!isOwner}
                      className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-300"
                    >
                      Gestion des utilisateurs
                    </span>
                    <span
                      data-yama-admin=""
                      hidden={!isOwner}
                      className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-300"
                    >
                      Sécurité principale
                    </span>
                    <span
                      data-yama-admin=""
                      hidden={!isOwner}
                      className="px-3 py-1.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-300"
                    >
                      Configuration système
                    </span>
                  </nav>
                </div>

                {(isOwner || isDir) && yamaSettings.length > 0 && (
                  <div data-yama-settings="" className="space-y-2">
                    <div className="text-xs font-semibold text-slate-300">
                      Paramètres de l&apos;application (`yama_settings` — `settings.view` / `settings.manage`)
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                      {yamaSettings.map((setting) => (
                        <form
                          key={setting.key}
                          onSubmit={(e) => {
                            e.preventDefault();
                            const input = e.currentTarget.elements.namedItem(
                              'settingValue'
                            ) as HTMLInputElement | null;
                            if (input) {
                              void handleSaveSetting(setting.key, input.value);
                            }
                          }}
                          className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-2"
                        >
                          <div className="text-[11px] text-slate-400">{setting.label}</div>
                          <div className="text-[10px] font-mono text-slate-500">{setting.key}</div>
                          <div className="flex gap-2">
                            <input
                              name="settingValue"
                              type="text"
                              defaultValue={setting.value}
                              className="flex-1 min-w-0 px-2.5 py-1.5 rounded bg-[#131A26] border border-slate-700 text-xs font-mono text-slate-100"
                            />
                            <button
                              type="submit"
                              disabled={savingSettingKey === setting.key}
                              className="px-3 py-1.5 rounded bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold shrink-0"
                            >
                              OK
                            </button>
                          </div>
                        </form>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </section>
      )}
    </div>
  );
}
