import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  Crown,
  Inbox,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  UserCheck,
  UserX,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
import { YAMA_DIRECTOR } from '../director/yamaDirector';
import { apiRequest } from '../lib/apiRequest';
import { FinancePaymentsPanel } from './FinancePaymentsPanel';
import { SecurityCenterPanel } from './SecurityCenterPanel';
import type {
  AdminAccountRecord,
  DirectorDecisionRecord,
  DirectorRequestRecord,
  DirectorUser,
  YamaModule,
  YamaNotificationRecord,
  YamaShopRecord,
} from '../types';

type DirectorSubTab = 'inbox' | 'finance' | 'shops' | 'admins' | 'security' | 'audit' | 'modules';

interface DirectorViewProps {
  onSpeakReport: (id: string, text: string) => void;
  onStopSpeaking: () => void;
  speakingId: string | null;
  onAskYamaSecurity: (prompt: string) => void;
}

interface PendingConfirmation {
  title: string;
  message: string;
  confirmLabel: string;
  tone: 'approve' | 'reject';
  onConfirm: () => Promise<void>;
}

export function DirectorView({
  onSpeakReport,
  onStopSpeaking,
  speakingId,
  onAskYamaSecurity,
}: DirectorViewProps) {
  const [subTab, setSubTab] = useState<DirectorSubTab>('inbox');
  const [currentUser, setCurrentUser] = useState<DirectorUser | null>(null);
  const [requests, setRequests] = useState<DirectorRequestRecord[]>([]);
  const [decisions, setDecisions] = useState<DirectorDecisionRecord[]>([]);
  const [shops, setShops] = useState<YamaShopRecord[]>([]);
  const [notifications, setNotifications] = useState<YamaNotificationRecord[]>([]);
  const [admins, setAdmins] = useState<AdminAccountRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<PendingConfirmation | null>(null);

  // Create request form
  const [newModule, setNewModule] = useState<YamaModule>('YAMA_PAYMENTS');
  const [newAction, setNewAction] = useState<string>(YAMA_DIRECTOR.protectedActions[0]);
  const [newTargetId, setNewTargetId] = useState<string>('1');
  const [newDescription, setNewDescription] = useState<string>('');

  // Create shop form
  const [newShopName, setNewShopName] = useState('');
  const [newShopOwner, setNewShopOwner] = useState('');
  const [newShopCategory, setNewShopCategory] = useState('E-Commerce & Tech');

  // Create admin form
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');

  const loadInbox = useCallback(async () => {
    setLoading(true);
    setErrorBanner(null);
    try {
      const meData = await apiRequest<{ user: DirectorUser | null }>('/api/director/me');

      let activeUser = meData.user;
      if (!activeUser) {
        const authData = await apiRequest<{ user: DirectorUser }>('/api/director/session', {
          method: 'POST',
          body: JSON.stringify({ role: 'director' }),
        });
        activeUser = authData.user;
      }
      setCurrentUser(activeUser);

      if (!YAMA_DIRECTOR.canDecide(activeUser)) {
        setRequests([]);
        setDecisions([]);
        setShops([]);
        setNotifications([]);
        setAdmins([]);
        return;
      }

      try {
        const [reqData, adminsData] = await Promise.all([
          apiRequest<{
            success: boolean;
            message?: string;
            requests?: DirectorRequestRecord[];
            decisions?: DirectorDecisionRecord[];
            shops?: YamaShopRecord[];
            notifications?: YamaNotificationRecord[];
          }>('/api/director/requests'),
          apiRequest<{
            success: boolean;
            admins?: AdminAccountRecord[];
          }>('/api/director/admins'),
        ]);

        setRequests(reqData.requests || []);
        setDecisions(reqData.decisions || []);
        setShops(reqData.shops || []);
        setNotifications(reqData.notifications || []);
        setAdmins(adminsData.admins || []);
      } catch (err) {
        setRequests([]);
        setDecisions([]);
        setShops([]);
        setNotifications([]);
        setAdmins([]);
        throw err;
      }
    } catch (err: unknown) {
      setErrorBanner(
        err instanceof Error ? err.message : 'Impossible de charger les données Directeur.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadInbox();
  }, [loadInbox]);

  const handleSwitchSessionRole = async (role: 'director' | 'admin' | 'user') => {
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      const data = await apiRequest<{ user: DirectorUser }>('/api/director/session', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      setCurrentUser(data.user);
      await loadInbox();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Erreur changement de session.');
    }
  };

  const executeRequestDecision = async (
    reqItem: DirectorRequestRecord,
    decision: 'approve' | 'reject'
  ) => {
    setBusyId(reqItem.id);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await apiRequest(
        `/api/director/requests/${encodeURIComponent(reqItem.id)}/${decision}`,
        { method: 'PATCH' }
      );
      setSuccessBanner(
        decision === 'approve'
          ? `YAMA : Décision « ${reqItem.action} » approuvée pour ${reqItem.module}.`
          : `YAMA : Demande « ${reqItem.action} » refusée.`
      );
      await loadInbox();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Erreur lors de la décision.');
    } finally {
      setBusyId(null);
    }
  };

  const approveYamaShop = async (shop: YamaShopRecord) => {
    setConfirmation({
      title: 'Directeur YAMA : confirmer l’approbation ?',
      message: `Voulez-vous activer officiellement la boutique « ${shop.name} » (ID #${shop.id}) et notifier le vendeur ?`,
      confirmLabel: 'APPROUVER LA BOUTIQUE',
      tone: 'approve',
      onConfirm: async () => {
        setBusyId(`shop-${shop.id}`);
        setErrorBanner(null);
        setSuccessBanner(null);
        try {
          await apiRequest(`/api/director/shops/${shop.id}/approve`, {
            method: 'PATCH',
          });
          setSuccessBanner('YAMA : Boutique approuvée avec succès !');
          await loadInbox();
        } catch (err: unknown) {
          setErrorBanner(
            `YAMA : ${err instanceof Error ? err.message : 'Erreur inconnue.'}`
          );
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const rejectYamaShop = async (shop: YamaShopRecord) => {
    setConfirmation({
      title: 'Directeur YAMA : refuser cette boutique ?',
      message: `La boutique « ${shop.name} » (ID #${shop.id}) passera au statut refusé et une notification sera envoyée au vendeur.`,
      confirmLabel: 'Refuser la boutique',
      tone: 'reject',
      onConfirm: async () => {
        setBusyId(`shop-${shop.id}`);
        setErrorBanner(null);
        setSuccessBanner(null);
        try {
          await apiRequest(`/api/director/shops/${shop.id}/reject`, {
            method: 'PATCH',
          });
          setSuccessBanner('YAMA : Boutique refusée et vendeur notifié.');
          await loadInbox();
        } catch (err: unknown) {
          setErrorBanner(
            `YAMA : ${err instanceof Error ? err.message : 'Erreur inconnue.'}`
          );
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleCreateRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDescription.trim()) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await apiRequest('/api/director/requests', {
        method: 'POST',
        body: JSON.stringify({
          module: newModule,
          target_id: Number(newTargetId) || 1,
          action: newAction,
          description: newDescription.trim(),
        }),
      });
      setNewDescription('');
      setSuccessBanner(`Demande créée dans ${newModule}.`);
      await loadInbox();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Erreur création demande.');
    }
  };

  const handleCreateShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newShopName.trim()) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await apiRequest('/api/director/shops', {
        method: 'POST',
        body: JSON.stringify({
          name: newShopName.trim(),
          owner_name: newShopOwner.trim() || 'Vendeur Yama Shop',
          category: newShopCategory,
        }),
      });
      setNewShopName('');
      setNewShopOwner('');
      setSuccessBanner('Nouvelle boutique ajoutée en attente d’approbation.');
      await loadInbox();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Erreur ajout boutique.');
    }
  };

  const handleMarkNotificationRead = async (id: number) => {
    try {
      await apiRequest(`/api/director/notifications/${id}/read`, {
        method: 'PATCH',
      });
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
    } catch {
      // ignore
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminName.trim() || !newAdminEmail.trim()) return;
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await apiRequest('/api/director/admins', {
        method: 'POST',
        body: JSON.stringify({
          name: newAdminName.trim(),
          email: newAdminEmail.trim(),
        }),
      });
      setNewAdminName('');
      setNewAdminEmail('');
      setSuccessBanner('Administrateur créé et journalisé dans YAMA_ADMIN.');
      await loadInbox();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Erreur création administrateur.');
    }
  };

  const handleSuspendAdmin = (admin: AdminAccountRecord) => {
    setConfirmation({
      title: 'Directeur YAMA : suspendre cet administrateur ?',
      message: `Le compte administrateur « ${admin.name} » (#${admin.id}) sera immédiatement suspendu et journalisé.`,
      confirmLabel: 'SUSPENDRE L’ADMIN',
      tone: 'reject',
      onConfirm: async () => {
        setBusyId(`admin-${admin.id}`);
        setErrorBanner(null);
        setSuccessBanner(null);
        try {
          await apiRequest(`/api/director/admins/${admin.id}/suspend`, {
            method: 'PATCH',
          });
          setSuccessBanner(`YAMA : Administrateur #${admin.id} (${admin.name}) suspendu.`);
          await loadInbox();
        } catch (err: unknown) {
          setErrorBanner(err instanceof Error ? err.message : 'Erreur pendant la suspension.');
        } finally {
          setBusyId(null);
        }
      },
    });
  };

  const handleReactivateAdmin = async (admin: AdminAccountRecord) => {
    setBusyId(`admin-${admin.id}`);
    setErrorBanner(null);
    setSuccessBanner(null);
    try {
      await apiRequest(`/api/director/admins/${admin.id}/reactivate`, {
        method: 'PATCH',
      });
      setSuccessBanner(`YAMA : Administrateur #${admin.id} (${admin.name}) réactivé.`);
      await loadInbox();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Erreur réactivation.');
    } finally {
      setBusyId(null);
    }
  };

  const pendingShopsCount = shops.filter((s) => s.status === 'pending').length;
  const unreadNotifCount = notifications.filter((n) => !n.is_read).length;
  const isOwner = currentUser?.role === 'admin';
  const isDirector = currentUser?.role === 'director';
  const canOperateAdminSpace = isOwner || isDirector;

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        {/* Header & Session Switch */}
        <section className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-amber-400 font-semibold">
              <Crown className="w-4 h-4" />
              <span>
                {isOwner
                  ? 'ESPACE ADMINISTRATEUR PRINCIPAL · PROPRIÉTAIRE (100 %)'
                  : isDirector
                  ? 'ESPACE DIRECTEUR GÉNÉRAL & TECHNIQUE'
                  : YAMA_DIRECTOR.name}
              </span>
              <span aria-hidden="true">·</span>
              <span className="uppercase tracking-wider">Gouvernance Humaine</span>
            </div>
            <h1 className="font-display text-2xl font-bold text-slate-100">
              YAMA SHOP — Administration Propriétaire &amp; Direction Générale
            </h1>
            <p className="text-sm text-slate-400">
              Gestion humaine souveraine des boutiques, vendeurs, paiements, commissions, administrateurs et sécurité (YAMA IA reste strictement Professeur IA).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleSwitchSessionRole('admin')}
              className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2 transition-colors ${
                isOwner
                  ? 'bg-sky-500 text-[#0B0F17] border-sky-500'
                  : 'bg-[#0B0F17] border-slate-700 text-slate-300 hover:border-sky-500/60'
              }`}
            >
              <Crown className="w-3.5 h-3.5" />
              <span>Propriétaire (100 %)</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchSessionRole('director')}
              className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2 transition-colors ${
                isDirector
                  ? 'bg-amber-500 text-[#0B0F17] border-amber-500'
                  : 'bg-[#0B0F17] border-slate-700 text-slate-300 hover:border-amber-500/60'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Directeur Général</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchSessionRole('user')}
              className={`px-3 py-2 rounded-lg border text-xs font-medium flex items-center gap-2 transition-colors ${
                currentUser?.role === 'user'
                  ? 'bg-red-500/20 border-red-500/50 text-red-300'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Client (403)</span>
            </button>
            <button
              type="button"
              onClick={() => void loadInbox()}
              aria-label="Actualiser"
              className="p-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-amber-400"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </section>

        {/* Espace dédié Propriétaire Principal (100 %) ou Directeur Général */}
        {canOperateAdminSpace && (
          <section className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-sm font-bold text-slate-100 flex items-center gap-2">
                {isOwner ? (
                  <>
                    <Crown className="w-4 h-4 text-sky-400" />
                    <span>Menu Administrateur Principal — Propriétaire (Accès total 100 %)</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-4 h-4 text-amber-400" />
                    <span>Menu Directeur Général &amp; Technique (Opérations, Commerce, Finance &amp; Technique)</span>
                  </>
                )}
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                {isOwner
                  ? 'Protection suprême active : aucun directeur ne peut supprimer ou rétrograder le Propriétaire.'
                  : 'Autorité opérationnelle complète (hors modification du Propriétaire Principal).'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2">
              {(
                [
                  { label: 'Tableau de bord', tab: 'inbox' },
                  { label: 'Finances & Paiements', tab: 'finance' },
                  { label: 'Boutiques & Vendeurs', tab: 'shops' },
                  { label: 'Utilisateurs & Admins', tab: 'admins' },
                  { label: 'Sécurité & Alertes', tab: 'security' },
                  { label: '19 Modules & Logs', tab: 'modules' },
                ] as const
              ).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => setSubTab(item.tab)}
                  className={`px-3 py-2 rounded-lg border text-xs font-medium text-left transition-colors ${
                    subTab === item.tab
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-300'
                      : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* KPI Metrics Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
            <div className="text-xs text-slate-400">Boîte de réception</div>
            <div className="mt-1 text-2xl font-mono font-bold text-amber-400 tabular-nums">
              {requests.length}
            </div>
            <div className="text-[11px] text-slate-500">Demandes en attente</div>
          </div>
          <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
            <div className="text-xs text-slate-400">Boutiques YAMA SHOP</div>
            <div className="mt-1 text-2xl font-mono font-bold text-slate-100 tabular-nums">
              {pendingShopsCount}
            </div>
            <div className="text-[11px] text-slate-500">En attente d&apos;approbation</div>
          </div>
          <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
            <div className="text-xs text-slate-400">Décisions journalisées</div>
            <div className="mt-1 text-2xl font-mono font-bold text-emerald-400 tabular-nums">
              {decisions.length}
            </div>
            <div className="text-[11px] text-slate-500">Historique audité</div>
          </div>
          <div className="p-4 rounded-xl bg-[#131A26] border border-slate-800/90">
            <div className="text-xs text-slate-400">Modules gouvernés</div>
            <div className="mt-1 text-2xl font-mono font-bold text-slate-100 tabular-nums">
              {YAMA_DIRECTOR.modules.length}
            </div>
            <div className="text-[11px] text-slate-500">
              {unreadNotifCount} notification(s) non lue(s)
            </div>
          </div>
        </section>

        {/* Alerts */}
        {errorBanner && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/40 text-sm text-red-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
              <span>{errorBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorBanner(null)}
              className="text-xs underline text-red-300 hover:text-white shrink-0"
            >
              Fermer
            </button>
          </div>
        )}

        {successBanner && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-sm text-emerald-200 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{successBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSuccessBanner(null)}
              className="text-xs underline text-emerald-300 hover:text-white shrink-0"
            >
              Fermer
            </button>
          </div>
        )}

        {/* Sub-navigation */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#131A26] border border-slate-800 rounded-lg w-fit">
          {(
            [
              { id: 'inbox', label: `Décisions (${requests.length})`, icon: Inbox },
              { id: 'finance', label: 'Finances & Paiements', icon: Wallet },
              { id: 'shops', label: `Boutiques (${pendingShopsCount})`, icon: Store },
              { id: 'admins', label: `Admins (${admins.length})`, icon: Users },
              { id: 'security', label: 'Super Sécurité', icon: ShieldAlert },
              { id: 'audit', label: `Journal & Notifs (${decisions.length})`, icon: Bell },
              { id: 'modules', label: '19 Modules YAMA', icon: Layers },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Sub-tab 1: Boîte de réception des décisions */}
        {subTab === 'inbox' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-3">
              {requests.length === 0 ? (
                <div className="p-6 rounded-xl bg-[#131A26] border border-slate-800 text-sm text-slate-400">
                  {canOperateAdminSpace
                    ? 'Aucune demande en attente dans la boîte de réception.'
                    : 'Accès bloqué (403) : activez le rôle Propriétaire Principal ou Directeur Général pour consulter les demandes.'}
                </div>
              ) : (
                requests.map((reqItem) => {
                  const isProtected = (
                    YAMA_DIRECTOR.protectedActions as readonly string[]
                  ).includes(reqItem.action);
                  const isBusy = busyId === reqItem.id;
                  return (
                    <div
                      key={reqItem.id}
                      className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs font-mono">
                          <span className="text-amber-400 font-semibold">{reqItem.module}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-300">Cible #{reqItem.target_id}</span>
                          <span className="text-slate-600">·</span>
                          <span className="text-slate-400">{reqItem.action}</span>
                        </div>
                        {isProtected && (
                          <span className="text-[11px] font-medium text-amber-300">
                            Action protégée
                          </span>
                        )}
                      </div>

                      <p className="text-sm text-slate-100 leading-relaxed">
                        {reqItem.description}
                      </p>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-800/80">
                        <span className="text-xs text-slate-500 font-mono">
                          {new Date(reqItem.createdAt).toLocaleString('fr-FR')}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmation({
                                title: 'Refuser cette demande ?',
                                message: `Confirmez-vous le refus de l'action « ${reqItem.action} » sur ${reqItem.module} ?`,
                                confirmLabel: 'Confirmer le refus',
                                tone: 'reject',
                                onConfirm: () => executeRequestDecision(reqItem, 'reject'),
                              })
                            }
                            className="px-3 py-1.5 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/15 text-xs font-medium flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Refuser</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              setConfirmation({
                                title: 'Approuver cette décision ?',
                                message: `Directeur YAMA : confirmer l'autorisation pour « ${reqItem.action} » (${reqItem.module}) ?`,
                                confirmLabel: 'Approuver',
                                tone: 'approve',
                                onConfirm: () => executeRequestDecision(reqItem, 'approve'),
                              })
                            }
                            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Approuver</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* New Request Form */}
            <form
              onSubmit={(e) => void handleCreateRequest(e)}
              className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
            >
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Plus className="w-4 h-4 text-amber-400" />
                <span>Nouvelle demande d&apos;autorisation</span>
              </h2>

              <div className="space-y-1.5">
                <label htmlFor="dir-module" className="text-xs text-slate-400">
                  Module YAMA concerné
                </label>
                <select
                  id="dir-module"
                  value={newModule}
                  onChange={(e) => setNewModule(e.target.value as YamaModule)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100 font-mono"
                >
                  {YAMA_DIRECTOR.modules.map((mod) => (
                    <option key={mod} value={mod}>
                      {mod}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label htmlFor="dir-action" className="text-xs text-slate-400">
                    Action protégée
                  </label>
                  <select
                    id="dir-action"
                    value={newAction}
                    onChange={(e) => setNewAction(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100 font-mono"
                  >
                    {YAMA_DIRECTOR.protectedActions.map((act) => (
                      <option key={act} value={act}>
                        {act}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="dir-target" className="text-xs text-slate-400">
                    ID Cible
                  </label>
                  <input
                    id="dir-target"
                    type="number"
                    min={1}
                    value={newTargetId}
                    onChange={(e) => setNewTargetId(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm font-mono text-slate-100"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="dir-desc" className="text-xs text-slate-400">
                  Description de la décision
                </label>
                <textarea
                  id="dir-desc"
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="Ex: Autoriser le remboursement commande #408..."
                  className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={!newDescription.trim()}
                className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-sm font-semibold transition-colors"
              >
                Soumettre au Directeur
              </button>
            </form>
          </div>
        )}

        {/* Sub-tab 2: Boutiques YAMA SHOP */}
        {subTab === 'shops' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-3">
              {shops.map((shop) => {
                const isBusy = busyId === `shop-${shop.id}`;
                return (
                  <div
                    key={shop.id}
                    className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2 text-xs font-mono text-slate-400">
                          <span className="text-amber-400">BOUTIQUE #{shop.id}</span>
                          <span>·</span>
                          <span>{shop.category}</span>
                        </div>
                        <h3 className="text-base font-semibold text-slate-100 mt-0.5">
                          {shop.name}
                        </h3>
                        <p className="text-xs text-slate-400">
                          Propriétaire : {shop.owner_name} (ID #{shop.owner_id})
                        </p>
                      </div>

                      <span
                        className={`text-xs font-mono font-semibold uppercase ${
                          shop.status === 'active'
                            ? 'text-emerald-400'
                            : shop.status === 'rejected'
                            ? 'text-red-400'
                            : 'text-amber-400'
                        }`}
                      >
                        {shop.status === 'active'
                          ? 'Active'
                          : shop.status === 'rejected'
                          ? 'Refusée'
                          : 'En attente'}
                      </span>
                    </div>

                    {shop.status === 'pending' && (
                      <div className="flex flex-wrap items-center justify-end gap-2.5 pt-3 border-t border-slate-800/80">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void rejectYamaShop(shop)}
                          className="px-3.5 py-2 rounded-lg border border-red-500/40 text-red-300 hover:bg-red-500/15 text-xs font-semibold"
                        >
                          Refuser
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void approveYamaShop(shop)}
                          className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-bold tracking-wide"
                        >
                          APPROUVER LA BOUTIQUE
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Add Shop Form */}
            <form
              onSubmit={(e) => void handleCreateShop(e)}
              className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
            >
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Store className="w-4 h-4 text-amber-400" />
                <span>Inscrire une boutique à valider</span>
              </h2>

              <div className="space-y-1.5">
                <label htmlFor="shop-name" className="text-xs text-slate-400">
                  Nom de la boutique
                </label>
                <input
                  id="shop-name"
                  type="text"
                  value={newShopName}
                  onChange={(e) => setNewShopName(e.target.value)}
                  placeholder="Ex: YAMA TECH STORE"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="shop-owner" className="text-xs text-slate-400">
                  Vendeur / Responsable
                </label>
                <input
                  id="shop-owner"
                  type="text"
                  value={newShopOwner}
                  onChange={(e) => setNewShopOwner(e.target.value)}
                  placeholder="Ex: Kougoum Junior"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="shop-cat" className="text-xs text-slate-400">
                  Catégorie
                </label>
                <input
                  id="shop-cat"
                  type="text"
                  value={newShopCategory}
                  onChange={(e) => setNewShopCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={!newShopName.trim()}
                className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-sm font-semibold"
              >
                Ajouter en file d&apos;approbation
              </button>
            </form>
          </div>
        )}

        {/* Sub-tab 3: Journal des décisions & Notifications */}
        {subTab === 'audit' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-100">
                Historique des décisions (`director_decisions`)
              </h2>
              {decisions.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Aucune décision enregistrée pour le moment.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {decisions.map((d) => (
                    <div
                      key={d.id}
                      className="p-3.5 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs font-mono">
                        <span className="text-amber-400">{d.action}</span>
                        <span className="text-slate-500">
                          {d.module} · #{d.target_id}
                        </span>
                      </div>
                      <p className="text-xs text-slate-200">{d.description}</p>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Directeur #{d.director_id} ·{' '}
                        {new Date(d.created_at).toLocaleString('fr-FR')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-100">
                Notifications vendeurs (`notifications`)
              </h2>
              {notifications.length === 0 ? (
                <p className="text-xs text-slate-400">
                  Aucune notification émise pour le moment.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-3.5 rounded-lg border space-y-1.5 ${
                        n.is_read
                          ? 'bg-[#0B0F17]/60 border-slate-800/70'
                          : 'bg-[#0B0F17] border-amber-500/40'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">
                          {n.title}
                        </span>
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={() => void handleMarkNotificationRead(n.id)}
                            className="text-[11px] text-amber-400 hover:underline"
                          >
                            Marquer lu
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-slate-300">{n.message}</p>
                      <div className="text-[11px] text-slate-500 font-mono">
                        Vendeur #{n.user_id} ·{' '}
                        {new Date(n.created_at).toLocaleString('fr-FR')}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Sub-tab 4: Modules & Actions protégées */}
        {subTab === 'modules' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-100">
                19 Modules sous gouvernance YAMA MODE DIRECTEUR
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                {YAMA_DIRECTOR.modules.map((mod) => (
                  <div
                    key={mod}
                    className="px-3 py-2.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-200 flex items-center justify-between"
                  >
                    <span>{mod}</span>
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-4 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
              <h2 className="font-display text-base font-semibold text-slate-100">
                Actions protégées (`protectedActions`)
              </h2>
              <div className="space-y-2">
                {YAMA_DIRECTOR.protectedActions.map((act) => (
                  <div
                    key={act}
                    className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-amber-500/30 text-xs font-mono text-amber-300"
                  >
                    {act}
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Sub-tab: Gestion des administrateurs (YAMA_ADMIN) */}
        {subTab === 'admins' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-3">
              {admins.length === 0 ? (
                <div className="p-8 rounded-xl bg-[#131A26] border border-slate-800/80 text-center space-y-2">
                  <Users className="w-8 h-8 text-slate-500 mx-auto" />
                  <p className="text-sm font-medium text-slate-200">
                    Aucun administrateur enregistré.
                  </p>
                </div>
              ) : (
                admins.map((admin) => (
                  <div
                    key={admin.id}
                    className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs text-slate-400">#{admin.id}</span>
                          <span className="text-sm font-semibold text-slate-100">
                            {admin.name}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-slate-400">{admin.email}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          Créé le {new Date(admin.created_at).toLocaleString('fr-FR')}
                          {admin.suspended_at
                            ? ` · Suspendu le ${new Date(admin.suspended_at).toLocaleString('fr-FR')} (par Directeur #${admin.suspended_by ?? 1})`
                            : ''}
                        </p>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded text-[11px] font-mono uppercase ${
                          admin.status === 'active'
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                            : 'bg-red-500/15 text-red-300 border border-red-500/40'
                        }`}
                      >
                        {admin.status}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                      {admin.status === 'active' ? (
                        <button
                          type="button"
                          disabled={busyId === `admin-${admin.id}` || !canOperateAdminSpace}
                          onClick={() => handleSuspendAdmin(admin)}
                          className="px-3.5 py-2 rounded-lg bg-red-600/20 hover:bg-red-600/30 border border-red-500/40 disabled:opacity-50 text-red-200 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <UserX className="w-3.5 h-3.5" />
                          <span>Suspendre l&apos;administrateur</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === `admin-${admin.id}` || !canOperateAdminSpace}
                          onClick={() => void handleReactivateAdmin(admin)}
                          className="px-3.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 disabled:opacity-50 text-emerald-200 text-xs font-semibold flex items-center gap-1.5"
                        >
                          <UserCheck className="w-3.5 h-3.5" />
                          <span>Réactiver</span>
                        </button>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>

            <form
              onSubmit={(e) => void handleCreateAdmin(e)}
              className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
            >
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Plus className="w-4 h-4 text-amber-400" />
                <span>Nommer un administrateur (`YAMA_ADMIN`)</span>
              </h2>
              <div className="space-y-1.5">
                <label htmlFor="admin-name" className="text-xs text-slate-400">
                  Nom complet
                </label>
                <input
                  id="admin-name"
                  type="text"
                  value={newAdminName}
                  onChange={(e) => setNewAdminName(e.target.value)}
                  placeholder="Ex: Admin Support — Yama Shop"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="admin-email" className="text-xs text-slate-400">
                  Email administrateur
                </label>
                <input
                  id="admin-email"
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="admin@yama-shop.local"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={!newAdminName.trim() || !newAdminEmail.trim() || !canOperateAdminSpace}
                className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F17] text-xs font-bold"
              >
                Ajouter l&apos;administrateur
              </button>
            </form>
          </div>
        )}

        {/* Sub-tab: YAMA SUPER SÉCURITÉ & ANTI-INTRUSION */}
        {subTab === 'security' && (
          <SecurityCenterPanel
            onSpeakReport={onSpeakReport}
            onStopSpeaking={onStopSpeaking}
            speakingId={speakingId}
            onAskYamaSecurity={onAskYamaSecurity}
            onAlertsChanged={() => void loadInbox()}
          />
        )}

        {/* Sub-tab: YAMA PAYMENT ENGINE & HIÉRARCHIE FINANCIÈRE */}
        {subTab === 'finance' && <FinancePaymentsPanel currentUser={currentUser} />}
      </div>

      {/* In-App Confirmation Modal (iframe-safe replacement for window.confirm) */}
      {confirmation && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-[#131A26] border border-slate-700 p-6 space-y-4 shadow-2xl">
            <h3 className="font-display text-lg font-bold text-slate-100">
              {confirmation.title}
            </h3>
            <p className="text-sm text-slate-300 leading-relaxed">
              {confirmation.message}
            </p>
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setConfirmation(null)}
                className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-300 hover:text-white"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={async () => {
                  const fn = confirmation.onConfirm;
                  setConfirmation(null);
                  await fn();
                }}
                className={`px-4 py-2 rounded-lg text-xs font-bold ${
                  confirmation.tone === 'approve'
                    ? 'bg-amber-500 hover:bg-amber-400 text-[#0B0F17]'
                    : 'bg-red-600 hover:bg-red-500 text-white'
                }`}
              >
                {confirmation.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
