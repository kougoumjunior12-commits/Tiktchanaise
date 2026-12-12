import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  KeyRound,
  Link2,
  Lock,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Unlock,
  Volume2,
} from 'lucide-react';
import { ApiHttpError, apiRequest } from '../lib/apiRequest';
import type {
  SecurityAccountLockRecord,
  SecurityAlertCategory,
  SecurityAlertRecord,
  SecurityAlertStatus,
  SecuritySeverity,
} from '../types';

interface SecurityCenterPanelProps {
  onSpeakReport: (id: string, text: string) => void;
  onStopSpeaking: () => void;
  speakingId: string | null;
  onAskYamaSecurity: (prompt: string) => void;
  onAlertsChanged?: () => void;
}

interface UrlAnalysisResult {
  alertId: number;
  severity: SecuritySeverity;
  title: string;
  warnings: string[];
  target: string;
  recommendation: string;
  note: string;
}

interface SecurityBriefingData {
  summary: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    total: number;
  };
  urgent: number;
  briefing: string;
}

const CATEGORIES: SecurityAlertCategory[] = [
  'PHISHING',
  'SUSPICIOUS_LINK',
  'LOGIN_FAILURE',
  'UNAUTHORIZED_ACCESS',
  'SECURITY_INCIDENT',
];

const SEVERITIES: SecuritySeverity[] = ['low', 'medium', 'high', 'critical'];

function severityBadgeClass(severity: SecuritySeverity): string {
  switch (severity) {
    case 'critical':
      return 'text-red-300 border-red-500/50 bg-red-500/15';
    case 'high':
      return 'text-amber-300 border-amber-500/50 bg-amber-500/15';
    case 'medium':
      return 'text-yellow-300 border-yellow-500/40 bg-yellow-500/10';
    default:
      return 'text-emerald-300 border-emerald-500/40 bg-emerald-500/10';
  }
}

export function SecurityCenterPanel({
  onSpeakReport,
  onStopSpeaking,
  speakingId,
  onAskYamaSecurity,
  onAlertsChanged,
}: SecurityCenterPanelProps) {
  // URL Anti-Phishing Analyzer
  const [urlInput, setUrlInput] = useState('');
  const [analyzingUrl, setAnalyzingUrl] = useState(false);
  const [urlResult, setUrlResult] = useState<UrlAnalysisResult | null>(null);

  // Manual Incident Report
  const [incCategory, setIncCategory] = useState<SecurityAlertCategory>('SUSPICIOUS_LINK');
  const [incSeverity, setIncSeverity] = useState<SecuritySeverity>('high');
  const [incTitle, setIncTitle] = useState('');
  const [incDesc, setIncDesc] = useState('');
  const [reportingIncident, setReportingIncident] = useState(false);

  // Director Alerts + Locks
  const [alerts, setAlerts] = useState<SecurityAlertRecord[]>([]);
  const [activeLocks, setActiveLocks] = useState<SecurityAccountLockRecord[]>([]);
  const [recentEventsCount, setRecentEventsCount] = useState(0);
  const [loadingAlerts, setLoadingAlerts] = useState(true);

  // Anti-Intrusion Login Protection Tester
  const [testIdentifier, setTestIdentifier] = useState('roi@yama.local');
  const [testPassword, setTestPassword] = useState('');
  const [loginTestResult, setLoginTestResult] = useState<string | null>(null);
  const [testingLogin, setTestingLogin] = useState(false);

  // YAMA IA Security Briefing
  const [briefingData, setBriefingData] = useState<SecurityBriefingData | null>(null);
  const [loadingBriefing, setLoadingBriefing] = useState(false);

  // Inline confirmation & feedback (iframe-safe)
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<{
    alertId: number;
    status: SecurityAlertStatus;
    label: string;
  } | null>(null);

  const loadSecurityDashboard = useCallback(async () => {
    setLoadingAlerts(true);
    setErrorMsg(null);
    try {
      const data = await apiRequest<{
        success?: boolean;
        message?: string;
        alerts?: SecurityAlertRecord[];
        activeLocks?: SecurityAccountLockRecord[];
        recentEventsCount?: number;
      }>('/api/director/security/alerts');
      setAlerts(data.alerts || []);
      setActiveLocks(data.activeLocks || []);
      setRecentEventsCount(data.recentEventsCount || 0);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Impossible de charger les alertes de sécurité.'
      );
    } finally {
      setLoadingAlerts(false);
    }
  }, []);

  useEffect(() => {
    void loadSecurityDashboard();
  }, [loadSecurityDashboard]);

  const handleAnalyzeUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || analyzingUrl) return;
    setAnalyzingUrl(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const data = await apiRequest<
        UrlAnalysisResult & { success?: boolean; message?: string }
      >('/api/security/analyze-url', {
        method: 'POST',
        body: JSON.stringify({ url: urlInput.trim() }),
      });
      setUrlResult(data);
      setSuccessMsg(`Lien analysé et enregistré dans les alertes (#${data.alertId}).`);
      await loadSecurityDashboard();
      onAlertsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Erreur d'analyse URL.");
    } finally {
      setAnalyzingUrl(false);
    }
  };

  const handleReportIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incTitle.trim() || !incDesc.trim() || reportingIncident) return;
    setReportingIncident(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const data = await apiRequest<{
        success?: boolean;
        message?: string;
        alertId?: number;
      }>('/api/security/report', {
        method: 'POST',
        body: JSON.stringify({
          category: incCategory,
          severity: incSeverity,
          title: incTitle.trim(),
          description: incDesc.trim(),
        }),
      });
      setIncTitle('');
      setIncDesc('');
      setSuccessMsg(`Incident #${data.alertId} enregistré et transmis au Directeur.`);
      await loadSecurityDashboard();
      onAlertsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Erreur d'enregistrement.");
    } finally {
      setReportingIncident(false);
    }
  };

  const handleTestLoginAttempt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testIdentifier.trim() || !testPassword || testingLogin) return;
    setTestingLogin(true);
    setErrorMsg(null);
    try {
      const data = await apiRequest<{
        success?: boolean;
        message?: string;
        locked?: boolean;
      }>('/api/login', {
        method: 'POST',
        body: JSON.stringify({
          email: testIdentifier.trim(),
          password: testPassword,
        }),
      });
      setLoginTestResult(`HTTP 200 — ${data.message || 'Réponse reçue.'}`);
      await loadSecurityDashboard();
      onAlertsChanged?.();
    } catch (err: unknown) {
      if (err instanceof ApiHttpError) {
        setLoginTestResult(`HTTP ${err.status} — ${err.message}`);
        await loadSecurityDashboard();
        onAlertsChanged?.();
      } else {
        setLoginTestResult(err instanceof Error ? err.message : 'Erreur réseau.');
      }
    } finally {
      setTestingLogin(false);
    }
  };

  const handleUnlockAccounts = async (identifierHash?: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const data = await apiRequest<{
        success?: boolean;
        unlocked?: number;
        message?: string;
      }>('/api/director/security/unlock', {
        method: 'POST',
        body: JSON.stringify(
          identifierHash ? { identifier_hash: identifierHash } : {}
        ),
      });
      setSuccessMsg(`${data.unlocked || 0} verrouillage(s) anti-intrusion levé(s).`);
      setLoginTestResult(null);
      await loadSecurityDashboard();
      onAlertsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur déblocage.');
    }
  };

  const handleUpdateAlert = async (alertId: number, status: SecurityAlertStatus) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      await apiRequest(`/api/director/security/alerts/${alertId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setSuccessMsg(`YAMA : décision enregistrée pour l'alerte #${alertId} (${status}).`);
      await loadSecurityDashboard();
      onAlertsChanged?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors du traitement.');
    }
  };

  const handleGenerateBriefing = async () => {
    setLoadingBriefing(true);
    setErrorMsg(null);
    try {
      const data = await apiRequest<
        SecurityBriefingData & { success?: boolean; message?: string }
      >('/api/director/security/briefing');
      setBriefingData(data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur rapport YAMA IA.');
    } finally {
      setLoadingBriefing(false);
    }
  };

  const isSpeakingBriefing = speakingId === 'security-briefing';

  return (
    <div className="space-y-6">
      {errorMsg && (
        <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/40 text-sm text-red-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs underline text-red-300"
          >
            Fermer
          </button>
        </div>
      )}

      {successMsg && (
        <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-sm text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{successMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setSuccessMsg(null)}
            className="text-xs underline text-emerald-300"
          >
            Fermer
          </button>
        </div>
      )}

      {/* Row 1: Anti-Phishing Analyzer + YAMA IA Briefing */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={(e) => void handleAnalyzeUrl(e)}
          className="lg:col-span-6 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Link2 className="w-4 h-4 text-amber-400" />
              <span>YAMA SUPER SÉCURITÉ · Analyse anti-phishing</span>
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Contrôle heuristique local des liens suspects (HTTPS, punycode, IP directe, mots de phishing). Les paramètres privés ne sont jamais stockés.
          </p>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="Colle un lien à analyser (ex: http://secure-login.192.168.1.5/verify)..."
              className="flex-1 px-3 py-2.5 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
            />
            <button
              type="submit"
              disabled={!urlInput.trim() || analyzingUrl}
              className="px-4 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold tracking-wide whitespace-nowrap"
            >
              {analyzingUrl ? 'ANALYSE…' : 'ANALYSER LE LIEN'}
            </button>
          </div>

          {urlResult && (
            <div className="p-4 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-100">{urlResult.title}</span>
                <span
                  className={`px-2 py-0.5 rounded border font-mono uppercase ${severityBadgeClass(
                    urlResult.severity
                  )}`}
                >
                  {urlResult.severity}
                </span>
              </div>
              <div className="text-slate-400 font-mono truncate">
                Cible enregistrée : {urlResult.target}
              </div>
              <p className="text-slate-300">
                Alertes :{' '}
                {urlResult.warnings.length > 0 ? urlResult.warnings.join(' · ') : 'Aucune'}
              </p>
              <p className="text-amber-300">Conseil : {urlResult.recommendation}</p>
              <p className="text-[11px] text-slate-500">{urlResult.note}</p>
            </div>
          )}
        </form>

        {/* YAMA IA - Rapport de Sécurité */}
        <div className="lg:col-span-6 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>YAMA IA · Rapport de sécurité</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={loadingBriefing}
                onClick={() => void handleGenerateBriefing()}
                className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-bold"
              >
                {loadingBriefing ? 'ANALYSE…' : 'ANALYSER LES MENACES'}
              </button>
              {briefingData && (
                <button
                  type="button"
                  onClick={() => {
                    if (isSpeakingBriefing) {
                      onStopSpeaking();
                    } else {
                      onSpeakReport('security-briefing', briefingData.briefing);
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-700 text-xs text-slate-200 hover:border-amber-500/50 flex items-center gap-1.5"
                >
                  {isSpeakingBriefing ? (
                    <>
                      <Square className="w-3 h-3 fill-amber-400 text-amber-400" />
                      <span>Arrêter</span>
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-amber-400" />
                      <span>Lire le rapport</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {briefingData ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-300">
                <span>Total : {briefingData.summary.total}</span>
                <span className="text-red-400">
                  Critiques : {briefingData.summary.critical}
                </span>
                <span className="text-amber-400">Élevées : {briefingData.summary.high}</span>
                <span className="text-yellow-300">
                  Moyennes : {briefingData.summary.medium}
                </span>
              </div>
              <pre className="p-3.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-300 whitespace-pre-wrap max-h-56 overflow-y-auto font-sans leading-relaxed">
                {briefingData.briefing}
              </pre>
              <button
                type="button"
                onClick={() =>
                  onAskYamaSecurity(
                    `Analyse ce rapport et présente-moi les décisions urgentes :\n\n${briefingData.briefing}`
                  )
                }
                className="px-3.5 py-2 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-xs font-semibold flex items-center gap-2"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Analyser avec YAMA IA dans le Dialogue</span>
              </button>
            </div>
          ) : (
            <p className="text-xs text-slate-400">
              Cliquez sur <strong>ANALYSER LES MENACES</strong> pour synthétiser les incidents en attente et préparer les décisions du Directeur.
            </p>
          )}
        </div>
      </div>

      {/* Row 2: Anti-Intrusion Login Protection + Report Incident */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* YAMA ANTI-INTRUSION */}
        <div className="lg:col-span-6 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-400" />
              <span>YAMA ANTI-INTRUSION · Protection des connexions</span>
            </h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {recentEventsCount} événement(s) · {activeLocks.length} blocage(s)
            </span>
          </div>
          <p className="text-xs text-slate-400">
            Empreintes HMAC-SHA256 non réversibles. Au bout de 5 tentatives échouées en 15 min, le compte est bloqué (HTTP 423) et une alerte critique est transmise au Directeur.
          </p>

          <form onSubmit={(e) => void handleTestLoginAttempt(e)} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={testIdentifier}
                onChange={(e) => setTestIdentifier(e.target.value)}
                placeholder="Identifiant (ex: roi@yama.local)"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
              <input
                type="password"
                value={testPassword}
                onChange={(e) => setTestPassword(e.target.value)}
                placeholder="Mot de passe à vérifier (/api/login)"
                className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={!testIdentifier.trim() || !testPassword || testingLogin}
                className="px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-amber-500/40 text-amber-300 hover:bg-amber-500/10 disabled:opacity-40 text-xs font-semibold flex items-center gap-1.5"
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>Tester /api/login</span>
              </button>
              {activeLocks.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleUnlockAccounts()}
                  className="px-3.5 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-semibold flex items-center gap-1.5"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Débloquer tout ({activeLocks.length})</span>
                </button>
              )}
            </div>
            {loginTestResult && (
              <div className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-300">
                {loginTestResult}
              </div>
            )}
          </form>

          {activeLocks.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-slate-800/80">
              {activeLocks.map((lock) => (
                <div
                  key={lock.identifier_hash}
                  className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-red-300 truncate">
                      Hash : {lock.identifier_hash.slice(0, 20)}…
                    </div>
                    <div className="text-slate-400">
                      {lock.failed_attempts} échecs · Jusqu&apos;à{' '}
                      {lock.locked_until
                        ? new Date(lock.locked_until).toLocaleTimeString('fr-FR')
                        : '—'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleUnlockAccounts(lock.identifier_hash)}
                    className="px-2.5 py-1 rounded border border-slate-700 text-slate-200 hover:text-white shrink-0"
                  >
                    Lever blocage
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Manual Incident Report */}
        <form
          onSubmit={(e) => void handleReportIncident(e)}
          className="lg:col-span-6 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3"
        >
          <h2 className="font-display text-base font-semibold text-slate-100">
            Enregistrer un incident (`/api/security/report`)
          </h2>
          <div className="grid grid-cols-2 gap-3">
            <select
              value={incCategory}
              onChange={(e) => setIncCategory(e.target.value as SecurityAlertCategory)}
              className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
            >
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              value={incSeverity}
              onChange={(e) => setIncSeverity(e.target.value as SecuritySeverity)}
              className="px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
            >
              {SEVERITIES.map((sev) => (
                <option key={sev} value={sev}>
                  Gravité : {sev}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            value={incTitle}
            onChange={(e) => setIncTitle(e.target.value)}
            maxLength={150}
            placeholder="Titre de l'incident..."
            className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
          />
          <textarea
            rows={2}
            value={incDesc}
            onChange={(e) => setIncDesc(e.target.value)}
            maxLength={2000}
            placeholder="Description détaillée de l'incident détecté..."
            className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 text-sm text-slate-100"
          />
          <button
            type="submit"
            disabled={!incTitle.trim() || !incDesc.trim() || reportingIncident}
            className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-xs font-bold"
          >
            {reportingIncident ? 'ENREGISTREMENT…' : "SIGNALER L'INCIDENT AU DIRECTEUR"}
          </button>
        </form>
      </div>

      {/* Row 3: Director Security Alerts Registry */}
      <div className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-semibold text-slate-100">
            Alertes de sécurité (`security_alerts` · {alerts.length})
          </h2>
          <button
            type="button"
            onClick={() => void loadSecurityDashboard()}
            className="px-3 py-1.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-300 hover:text-amber-400 flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingAlerts ? 'animate-spin' : ''}`} />
            <span>ACTUALISER LES ALERTES</span>
          </button>
        </div>

        {alerts.length === 0 ? (
          <p className="text-xs text-slate-400">Aucune alerte enregistrée.</p>
        ) : (
          <div className="space-y-3">
            {alerts.map((alert) => {
              const canReview =
                alert.status !== 'resolved' && alert.status !== 'false_positive';
              return (
                <div
                  key={alert.id}
                  className="p-4 rounded-lg bg-[#0B0F17] border border-slate-800 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                      <span
                        className={`px-2 py-0.5 rounded border uppercase ${severityBadgeClass(
                          alert.severity
                        )}`}
                      >
                        {alert.severity}
                      </span>
                      <span className="text-amber-400">{alert.category}</span>
                      <span className="text-slate-600">·</span>
                      <span className="text-slate-400">#{alert.id}</span>
                    </div>
                    <span className="text-xs font-mono text-slate-400">
                      Statut : {alert.status} ·{' '}
                      {new Date(alert.created_at).toLocaleString('fr-FR')}
                    </span>
                  </div>

                  <div className="text-sm font-semibold text-slate-100">{alert.title}</div>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {alert.description}
                  </p>
                  {alert.target && (
                    <div className="text-[11px] font-mono text-slate-500 truncate">
                      Cible : {alert.target}
                    </div>
                  )}

                  {canReview && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-800/80">
                      {(
                        [
                          { status: 'investigating', label: 'Examiner' },
                          { status: 'reviewed', label: 'Vérifié' },
                          { status: 'resolved', label: 'Résoudre' },
                          { status: 'false_positive', label: 'Faux positif' },
                        ] as const
                      ).map((action) => (
                        <button
                          key={action.status}
                          type="button"
                          onClick={() =>
                            setPendingAction({
                              alertId: alert.id,
                              status: action.status,
                              label: action.label,
                            })
                          }
                          className="px-3 py-1.5 rounded-md border border-slate-700 text-xs text-slate-200 hover:border-amber-500/60 hover:text-amber-300"
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* In-App Confirmation Dialog for Security Decisions */}
      {pendingAction && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-[#131A26] border border-slate-700 p-6 space-y-4">
            <h3 className="font-display text-lg font-bold text-slate-100">
              Confirmer cette décision ?
            </h3>
            <p className="text-sm text-slate-300">
              Marquer l&apos;alerte #{pendingAction.alertId} comme « {pendingAction.label} » ?
            </p>
            <div className="flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setPendingAction(null)}
                className="px-4 py-2 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  const act = pendingAction;
                  setPendingAction(null);
                  void handleUpdateAlert(act.alertId, act.status);
                }}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-bold"
              >
                Confirmer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
