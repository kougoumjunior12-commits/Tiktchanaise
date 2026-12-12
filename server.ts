import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type, ThinkingLevel } from '@google/genai';
import type {
  ChatMessage,
  ChatMode,
  CyberExam,
  CyberLesson,
  DevicePermissionStatus,
  DeviceType,
  DirectorUser,
  MarketTrend,
  PaymentProvider,
  ProfessorCourse,
  ProfessorExamQuestion,
  ProfessorExamResult,
  ProfessorExerciseAttempt,
  ProfessorLesson,
  ProfessorLevel,
  ProfessorLibraryItem,
  ProfessorState,
  ProfessorSubject,
  ProjectNote,
  SecurityAlertCategory,
  SecurityAlertStatus,
  SecurityLevel,
  SecuritySeverity,
  StrategyDashboardState,
  YamaAuthorityRole,
  YamaAuthorityState,
  YamaDirectorState,
  YamaFinanceState,
  YamaMemoryState,
  YamaModule,
  YamaPaymentRecord,
  YamaSecurityState,
  YamaSettingRecord,
  YamaUniverseState,
} from './src/types.ts';
import {
  YAMA_DIRECTOR,
  approveDirectorRequest,
  createDirectorRequest,
  rejectDirectorRequest,
} from './src/director/yamaDirector.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MEMORY_FILE = path.resolve(__dirname, 'yama_memoire.json');

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'Clé API Gemini manquante. Veuillez configurer GEMINI_API_KEY dans le panneau Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function computeLevel(jour: number): SecurityLevel {
  if (jour <= 30) return 'Débutant';
  if (jour <= 60) return 'Intermédiaire';
  return 'Pro';
}

const PRIMARY_TEXT_MODEL = 'gemini-4-hydrogen';
const FALLBACK_TEXT_MODEL = 'gemini-3.1-flash-lite';
let primaryQuotaCooldownUntil = 0;

function isQuotaOrOverloadError(err: unknown): { isQuota: boolean; isTransient: boolean } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const status = (err as { status?: number })?.status;
  const isQuota =
    status === 429 || /429|resource_exhausted|quota|rate.?limit/i.test(raw);
  const isTransient =
    status === 503 ||
    status === 504 ||
    /503|504|unavailable|overloaded|délai d’attente|timed out/i.test(raw);
  return { isQuota, isTransient };
}

async function generateTextWithFallback(
  ai: GoogleGenAI,
  params: Omit<Parameters<GoogleGenAI['models']['generateContent']>[0], 'model'>,
  timeoutMs = 20000
) {
  const useFallbackDirectly = Date.now() < primaryQuotaCooldownUntil;
  const modelsToTry = useFallbackDirectly
    ? [FALLBACK_TEXT_MODEL]
    : [PRIMARY_TEXT_MODEL, FALLBACK_TEXT_MODEL];

  let lastError: unknown;
  for (let i = 0; i < modelsToTry.length; i += 1) {
    const model = modelsToTry[i];
    try {
      return await withGeminiTimeout(
        () => ai.models.generateContent({ ...params, model }),
        timeoutMs
      );
    } catch (err: unknown) {
      lastError = err;
      const { isQuota, isTransient } = isQuotaOrOverloadError(err);
      if (model === PRIMARY_TEXT_MODEL && isQuota) {
        // Put primary model in cooldown so subsequent requests don't keep hitting 429
        primaryQuotaCooldownUntil = Date.now() + 15 * 60 * 1000;
      }
      const hasFallback = i + 1 < modelsToTry.length;
      if (hasFallback && (isQuota || isTransient)) {
        continue;
      }
      throw err;
    }
  }
  throw lastError;
}

async function withGeminiTimeout<T>(task: () => Promise<T>, timeoutMs = 20000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(
        `Délai d’attente dépassé (${Math.round(timeoutMs / 1000)}s) avec Gemini.`
      ) as Error & { status?: number };
      err.status = 504;
      reject(err);
    }, timeoutMs);
  });

  try {
    return await Promise.race([task(), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function sendGeminiError(res: express.Response, error: unknown, routeLabel: string): void {
  const rawMsg = error instanceof Error ? error.message : 'Erreur serveur inconnue';

  const statusMatch =
    (typeof (error as { status?: number })?.status === 'number'
      ? (error as { status: number }).status
      : undefined) ||
    (/503|unavailable|overloaded|service unavailable/i.test(rawMsg)
      ? 503
      : /504|délai d’attente|timed out/i.test(rawMsg)
      ? 504
      : /429|resource_exhausted|quota/i.test(rawMsg)
      ? 429
      : /403|401|api_key_invalid|permission_denied/i.test(rawMsg)
      ? 403
      : 500);

  if (statusMatch !== 429) {
    console.error(`Erreur ${routeLabel}:`, rawMsg);
  } else {
    console.warn(`Quota Gemini atteint sur ${routeLabel} (HTTP 429).`);
  }

  let userMessage = rawMsg;
  if (statusMatch === 503) {
    userMessage =
      'Gemini est temporairement indisponible ou surchargé (Erreur 503). Aucune réponse n’a été générée. Cliquez sur Réessayer dans un instant, Roi.';
  } else if (statusMatch === 504) {
    userMessage =
      'Gemini a mis trop de temps à répondre (Délai dépassé). Cliquez sur Réessayer, Roi.';
  } else if (statusMatch === 429) {
    userMessage =
      'Quota gratuit Gemini dépassé (Erreur 429). Patientez quelques instants ou sélectionnez une clé API avec facturation activée dans Settings > Secrets pour augmenter votre quota, Roi.';
  } else if (statusMatch === 403) {
    userMessage =
      'Clé API Gemini invalide ou refusée. Vérifiez GEMINI_API_KEY dans Settings > Secrets.';
  }

  res.status(statusMatch).json({ error: userMessage, code: statusMatch });
}

function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

function getDefaultExams(): CyberExam[] {
  return [
    {
      id: 'exam-deb-1',
      titre: 'Contrôle Fondamentaux : Mots de passe, HTTPS & Phishing',
      date: addDaysISO(5),
      heure: '18:00',
      niveau: 'Débutant',
      sujets: 'Gestionnaires de mots de passe, vérification TLS/HTTPS, détection de liens piégés.',
      statut: 'planifie',
    },
    {
      id: 'exam-deb-2',
      titre: 'Bilan Palier Débutant : Protection E-Commerce (Yama Shop)',
      date: addDaysISO(14),
      heure: '19:00',
      niveau: 'Débutant',
      sujets: 'Sécurité des formulaires HTTP, cookies de session, hygiène Wi-Fi et téléphone.',
      statut: 'planifie',
    },
    {
      id: 'exam-inter-1',
      titre: 'Examen Défense Web : XSS, SQLi & CSRF',
      date: addDaysISO(28),
      heure: '18:30',
      niveau: 'Intermédiaire',
      sujets: 'Validation côté serveur, requêtes préparées, jetons anti-CSRF, durcissement pare-feu.',
      statut: 'planifie',
    },
    {
      id: 'exam-pro-1',
      titre: 'Certification Interne Pro : Audit Défensif & Réponse Incident',
      date: addDaysISO(45),
      heure: '20:00',
      niveau: 'Pro',
      sujets: 'Analyse de journaux, détection d’intrusion, confinement et plan de reprise.',
      statut: 'planifie',
    },
  ];
}

function getDefaultDirectorState(): YamaDirectorState {
  const now = new Date().toISOString();
  return {
    requests: [
      {
        id: 'req-payments-204',
        module: 'YAMA_PAYMENTS',
        target_id: 204,
        action: 'wallet_transfer',
        description:
          'Autoriser le transfert de règlement fournisseur (250 000 FCFA) depuis YAMA_WALLET.',
        requestedBy: 'YAMA_PAYMENTS',
        payload: { montant: 250000, devise: 'XAF', destinataire: 'Fournisseur Officiel' },
        status: 'pending',
        createdAt: now,
        decidedBy: null,
        decidedAt: null,
      },
      {
        id: 'req-sec-12',
        module: 'YAMA_SUPER_SECURITY',
        target_id: 12,
        action: 'security_configuration',
        description:
          'Activer le verrouillage strict des jetons API et rotation des clés sur YAMA_SHOP.',
        requestedBy: 'YAMA_SUPER_SECURITY',
        payload: { hsts: true, strictTokens: true },
        status: 'pending',
        createdAt: now,
        decidedBy: null,
        decidedAt: null,
      },
      {
        id: 'req-auto-1',
        module: 'YAMA_AUTO',
        target_id: 1,
        action: 'vehicle_command',
        description:
          'Autoriser la session de diagnostic télémétrique lecture seule sur le pont série.',
        requestedBy: 'YAMA_AUTO',
        payload: { mode: 'read_only_obd2' },
        status: 'pending',
        createdAt: now,
        decidedBy: null,
        decidedAt: null,
      },
    ],
    decisions: [],
    shops: [
      {
        id: 1,
        name: 'YAMA SHOP — Boutique Principale',
        owner_id: 101,
        owner_name: 'Kougoum Junior (Vendeur)',
        category: 'E-Commerce & Tech',
        status: 'pending',
        created_at: now,
      },
      {
        id: 2,
        name: 'YAMA MARKET — Accessoires Pro',
        owner_id: 102,
        owner_name: 'Atelier Yama',
        category: 'Électronique & Sécurité',
        status: 'pending',
        created_at: now,
      },
    ],
    notifications: [],
    admins: [
      {
        id: 10,
        name: 'Admin Opérations — Yama Shop',
        email: 'ops.admin@yama-shop.local',
        role: 'admin',
        status: 'active',
        created_at: now,
        suspended_at: null,
        suspended_by: null,
      },
      {
        id: 11,
        name: 'Admin Modération — Yama Market',
        email: 'moderation.admin@yama-market.local',
        role: 'admin',
        status: 'active',
        created_at: now,
        suspended_at: null,
        suspended_by: null,
      },
    ],
  };
}

function getUser(req: express.Request): DirectorUser | null {
  const cookieHeader = req.headers.cookie || '';
  const cookies = new Map<string, string>();
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx !== -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      cookies.set(k, v);
    }
  }

  const headerRole =
    typeof req.headers['x-yama-role'] === 'string'
      ? req.headers['x-yama-role'].trim()
      : undefined;
  const role = headerRole || cookies.get('yama_director_role');

  const directorEmail =
    (process.env.DIRECTOR_EMAIL || 'kougoumjunior12@gmail.com').trim().toLowerCase();

  if (role === 'director') {
    return {
      id: 1,
      name: 'Kougoum Junior (Roi)',
      email: directorEmail,
      role: 'director',
    };
  }
  if (role === 'admin') {
    return {
      id: 3,
      name: 'Administrateur Principal (YAMA)',
      email: 'admin@yama-universe.local',
      role: 'admin',
    };
  }
  if (role === 'user') {
    return {
      id: 2,
      name: 'Utilisateur Standard',
      email: 'utilisateur@yama.local',
      role: 'user',
    };
  }
  return null;
}

function authenticateUser(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const user = getUser(req);
  if (!user) {
    res.status(401).json({
      success: false,
      message: 'Session utilisateur introuvable.',
    });
    return;
  }
  (req as RequestWithDirector).user = user;
  next();
}

function normalizeDirectorState(raw?: Partial<YamaDirectorState>): YamaDirectorState {
  const defaults = getDefaultDirectorState();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    requests: Array.isArray(raw.requests) ? raw.requests : defaults.requests,
    decisions: Array.isArray(raw.decisions) ? raw.decisions : defaults.decisions,
    shops: Array.isArray(raw.shops) && raw.shops.length > 0 ? raw.shops : defaults.shops,
    notifications: Array.isArray(raw.notifications) ? raw.notifications : defaults.notifications,
    admins:
      Array.isArray(raw.admins) && raw.admins.length > 0
        ? raw.admins.map((a) => ({
            ...a,
            status: a.status === 'suspended' ? 'suspended' : 'active',
            suspended_at: a.suspended_at ?? null,
            suspended_by: a.suspended_by ?? null,
          }))
        : defaults.admins,
  };
}

function yamaDirectorLog(
  state: YamaMemoryState,
  directorId: number,
  action: string,
  targetType: string,
  targetId: number,
  details: Record<string, unknown> = {}
): void {
  const dir = normalizeDirectorState(state.director);
  const nextDecisionId = dir.decisions.reduce((max, d) => Math.max(max, d.id), 0) + 1;
  dir.decisions.unshift({
    id: nextDecisionId,
    director_id: directorId,
    module: 'YAMA_ADMIN',
    target_id: targetId,
    action,
    description: `${action} (${targetType} #${targetId}) · ${JSON.stringify(details)}`,
    created_at: new Date().toISOString(),
  });
  state.director = dir;
}

// =============================================
// YAMA SUPER SÉCURITÉ & ANTI-INTRUSION
// =============================================
const SECURITY_SECRET_FILE = path.resolve(__dirname, '.yama_security_secret');

const YAMA_SECURITY = {
  name: 'YAMA SUPER SÉCURITÉ',
  status: 'active',
  MAX_ATTEMPTS: 5,
  LOCK_MINUTES: 15,
  WINDOW_MINUTES: 15,
  categories: [
    'PHISHING',
    'SUSPICIOUS_LINK',
    'LOGIN_FAILURE',
    'UNAUTHORIZED_ACCESS',
    'SECURITY_INCIDENT',
    'login_protection',
  ] as const,
  severities: ['low', 'medium', 'high', 'critical'] as const,
};

let cachedSecuritySecret: string | null = null;
function getSecurityHashSecret(): string {
  if (
    process.env.SECURITY_HASH_SECRET &&
    process.env.SECURITY_HASH_SECRET.length >= 32
  ) {
    return process.env.SECURITY_HASH_SECRET;
  }
  if (cachedSecuritySecret) return cachedSecuritySecret;
  try {
    if (fs.existsSync(SECURITY_SECRET_FILE)) {
      const existing = fs.readFileSync(SECURITY_SECRET_FILE, 'utf-8').trim();
      if (existing.length >= 32) {
        cachedSecuritySecret = existing;
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECURITY_SECRET_FILE, generated, { mode: 0o600 });
    cachedSecuritySecret = generated;
    return generated;
  } catch {
    cachedSecuritySecret = crypto.randomBytes(32).toString('hex');
    return cachedSecuritySecret;
  }
}

function yamaSecurityHash(value: string): string {
  return crypto
    .createHmac('sha256', getSecurityHashSecret())
    .update(String(value).trim().toLowerCase())
    .digest('hex');
}

function yamaGetClientIp(req: express.Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function getDefaultSecurityState(): YamaSecurityState {
  return {
    alerts: [],
    login_events: [],
    account_locks: [],
  };
}

function normalizeSecurityState(raw?: Partial<YamaSecurityState>): YamaSecurityState {
  if (!raw || typeof raw !== 'object') return getDefaultSecurityState();
  return {
    alerts: Array.isArray(raw.alerts) ? raw.alerts : [],
    login_events: Array.isArray(raw.login_events) ? raw.login_events : [],
    account_locks: Array.isArray(raw.account_locks) ? raw.account_locks : [],
  };
}

function yamaSendDirectorAlert(
  state: YamaMemoryState,
  {
    userId = null,
    category,
    severity,
    title,
    description,
    target = null,
  }: {
    userId?: number | null;
    category: SecurityAlertCategory;
    severity: SecuritySeverity;
    title: string;
    description: string;
    target?: string | null;
  }
): number {
  const sec = normalizeSecurityState(state.security);
  const dir = normalizeDirectorState(state.director);
  const nextAlertId = sec.alerts.reduce((m, a) => Math.max(m, a.id), 0) + 1;
  const now = new Date().toISOString();

  sec.alerts.unshift({
    id: nextAlertId,
    user_id: userId,
    category,
    severity,
    title,
    description,
    target,
    status: 'pending',
    reviewed_by: null,
    reviewed_at: null,
    created_at: now,
  });
  if (sec.alerts.length > 300) {
    sec.alerts = sec.alerts.slice(0, 300);
  }

  const nextNotifId = dir.notifications.reduce((m, n) => Math.max(m, n.id), 0) + 1;
  dir.notifications.unshift({
    id: nextNotifId,
    user_id: 1,
    title: `YAMA ANTI-INTRUSION : ${title}`,
    message: description,
    is_read: false,
    created_at: now,
  });

  state.security = sec;
  state.director = dir;
  return nextAlertId;
}

function yamaCheckLoginLock(
  state: YamaMemoryState,
  identifier: string
): { blocked: boolean; attempts: number; remainingSeconds?: number } {
  const sec = normalizeSecurityState(state.security);
  const identifierHash = yamaSecurityHash(identifier);
  const lock = sec.account_locks.find((l) => l.identifier_hash === identifierHash);

  if (!lock || !lock.locked_until) {
    return { blocked: false, attempts: lock?.failed_attempts || 0 };
  }

  const until = new Date(lock.locked_until);
  const now = new Date();
  if (until > now) {
    return {
      blocked: true,
      attempts: lock.failed_attempts,
      remainingSeconds: Math.ceil((until.getTime() - now.getTime()) / 1000),
    };
  }

  // Expired lock: clear cleanly
  lock.failed_attempts = 0;
  lock.locked_until = null;
  lock.updated_at = now.toISOString();
  state.security = sec;
  saveMemory(state);
  return { blocked: false, attempts: 0 };
}

function yamaRecordLoginFailure(
  state: YamaMemoryState,
  identifier: string,
  req: express.Request,
  userId: number | null = null
): { attempts: number; blocked: boolean; alertId?: number } {
  const sec = normalizeSecurityState(state.security);
  const identifierHash = yamaSecurityHash(identifier);
  const ipHash = yamaSecurityHash(yamaGetClientIp(req));
  const now = new Date();
  const windowStartMs = now.getTime() - YAMA_SECURITY.WINDOW_MINUTES * 60 * 1000;

  const nextEventId = sec.login_events.reduce((m, e) => Math.max(m, e.id), 0) + 1;
  sec.login_events.unshift({
    id: nextEventId,
    user_id: userId,
    identifier_hash: identifierHash,
    ip_hash: ipHash,
    event_type: 'LOGIN_FAILURE',
    success: 0,
    created_at: now.toISOString(),
  });
  if (sec.login_events.length > 500) {
    sec.login_events = sec.login_events.slice(0, 500);
  }

  const recentFailures = sec.login_events.filter(
    (e) =>
      e.identifier_hash === identifierHash &&
      e.success === 0 &&
      new Date(e.created_at).getTime() >= windowStartMs
  ).length;

  state.security = sec;
  let alertId: number | undefined;

  if (recentFailures >= YAMA_SECURITY.MAX_ATTEMPTS) {
    const lockedUntil = new Date(
      now.getTime() + YAMA_SECURITY.LOCK_MINUTES * 60 * 1000
    ).toISOString();
    const existing = sec.account_locks.find((l) => l.identifier_hash === identifierHash);
    if (existing) {
      existing.failed_attempts = recentFailures;
      existing.locked_until = lockedUntil;
      existing.reason = 'Trop de tentatives de connexion échouées';
      existing.updated_at = now.toISOString();
    } else {
      const nextLockId = sec.account_locks.reduce((m, l) => Math.max(m, l.id), 0) + 1;
      sec.account_locks.push({
        id: nextLockId,
        identifier_hash: identifierHash,
        user_id: userId,
        failed_attempts: recentFailures,
        locked_until: lockedUntil,
        reason: 'Trop de tentatives de connexion échouées',
        updated_at: now.toISOString(),
      });
    }

    alertId = yamaSendDirectorAlert(state, {
      userId,
      category: 'LOGIN_FAILURE',
      severity: 'high',
      title: 'Compte temporairement bloqué',
      description: `Un identifiant de connexion a atteint ${recentFailures} échecs en 15 minutes. Empreinte IP : ${ipHash.slice(0, 16)}… Blocage temporaire de 15 minutes.`,
    });
  }

  saveMemory(state);
  return {
    attempts: recentFailures,
    blocked: recentFailures >= YAMA_SECURITY.MAX_ATTEMPTS,
    alertId,
  };
}

function yamaRecordLoginSuccess(
  state: YamaMemoryState,
  identifier: string,
  req: express.Request,
  userId: number | null = null
): void {
  const sec = normalizeSecurityState(state.security);
  const identifierHash = yamaSecurityHash(identifier);
  const ipHash = yamaSecurityHash(yamaGetClientIp(req));
  const now = new Date().toISOString();

  const nextEventId = sec.login_events.reduce((m, e) => Math.max(m, e.id), 0) + 1;
  sec.login_events.unshift({
    id: nextEventId,
    user_id: userId,
    identifier_hash: identifierHash,
    ip_hash: ipHash,
    event_type: 'LOGIN_SUCCESS',
    success: 1,
    created_at: now,
  });
  sec.account_locks = sec.account_locks.filter(
    (l) => l.identifier_hash !== identifierHash
  );
  state.security = sec;
  saveMemory(state);
}

interface RequestWithDirector extends express.Request {
  director?: DirectorUser;
  user?: DirectorUser;
  yamaUser?: {
    id: string;
    role: YamaAuthorityRole;
  };
}

// =============================================
// YAMA — AUTORITÉS & PERMISSIONS GRANULAIRES
// =============================================
const VALID_AUTHORITY_ROLES: YamaAuthorityRole[] = [
  'primary_admin',
  'director',
  'customer',
];

const YAMA_ACCESS: Record<YamaAuthorityRole, string[]> = {
  primary_admin: ['*'],
  director: [
    'market.*',
    'finance.*',
    'payments.*',
    'sellers.*',
    'customers.*',
    'orders.*',
    'products.*',
    'technical.*',
    'operations.*',
    'reports.*',
    'notifications.*',
    'settings.view',
    'settings.manage',
    'application.view',
    'application.manage',
  ],
  customer: ['market.view', 'orders.view'],
};

function getDefaultYamaSettings(): YamaSettingRecord[] {
  const now = new Date().toISOString();
  return [
    {
      key: 'app_mode',
      label: 'Mode de fonctionnement YAMA',
      value: 'production_guard',
      updated_at: now,
      updated_by: '1',
    },
    {
      key: 'shop_currency',
      label: 'Devise principale YAMA SHOP',
      value: 'MAD',
      updated_at: now,
      updated_by: '1',
    },
    {
      key: 'director_approval_required',
      label: 'Validation Directeur obligatoire (actions sensibles)',
      value: 'true',
      updated_at: now,
      updated_by: '1',
    },
  ];
}

function normalizeYamaSettings(raw?: YamaSettingRecord[]): YamaSettingRecord[] {
  const defaults = getDefaultYamaSettings();
  if (!Array.isArray(raw) || raw.length === 0) return defaults;
  return raw.map((s) => ({
    key: String(s.key || '').trim(),
    label: String(s.label || s.key || '').trim(),
    value: String(s.value ?? ''),
    updated_at: typeof s.updated_at === 'string' ? s.updated_at : new Date().toISOString(),
    updated_by: s.updated_by ? String(s.updated_by) : null,
  }));
}

function getDefaultAuthorityState(): YamaAuthorityState {
  const now = new Date().toISOString();
  const directorEmail = (
    process.env.DIRECTOR_EMAIL || 'kougoumjunior12@gmail.com'
  )
    .trim()
    .toLowerCase();
  return {
    users: [
      {
        id: '3',
        name: 'Administrateur Principal (YAMA)',
        email: 'admin@yama-universe.local',
        yama_role: 'primary_admin',
        updated_at: now,
      },
      {
        id: '1',
        name: 'Kougoum Junior (Roi)',
        email: directorEmail,
        yama_role: 'director',
        updated_at: now,
      },
      {
        id: '2',
        name: 'Utilisateur Standard',
        email: 'utilisateur@yama.local',
        yama_role: 'customer',
        updated_at: now,
      },
    ],
    logs: [],
  };
}

function normalizeAuthorityState(
  raw?: Partial<YamaAuthorityState>
): YamaAuthorityState {
  const defaults = getDefaultAuthorityState();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    users:
      Array.isArray(raw.users) && raw.users.length > 0
        ? raw.users.map((u) => ({
            ...u,
            id: String(u.id),
            yama_role: VALID_AUTHORITY_ROLES.includes(u.yama_role)
              ? u.yama_role
              : 'customer',
          }))
        : defaults.users,
    logs: Array.isArray(raw.logs) ? raw.logs : [],
  };
}

const yamaAuthority = {
  loadDatabaseUser(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void {
    try {
      const reqWithUser = req as RequestWithDirector;
      const user = reqWithUser.user ?? getUser(req) ?? undefined;
      if (!user || !user.id) {
        res.status(401).json({
          success: false,
          message: 'Connexion nécessaire.',
        });
        return;
      }

      const state = loadMemory();
      const auth = normalizeAuthorityState(state.authority);
      const dbUser = auth.users.find((u) => u.id === String(user.id));

      if (!dbUser) {
        res.status(401).json({
          success: false,
          message: 'Utilisateur introuvable.',
        });
        return;
      }

      reqWithUser.yamaUser = {
        id: String(dbUser.id),
        role: dbUser.yama_role,
      };
      next();
    } catch (error) {
      console.error('YAMA AUTH DATABASE:', error);
      res.status(503).json({
        success: false,
        message: "Service d'autorisation temporairement indisponible.",
      });
    }
  },

  authorize(permission: string) {
    return (
      req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ): void => {
      const role = (req as RequestWithDirector).yamaUser?.role;
      const permissions = role ? YAMA_ACCESS[role] || [] : [];

      const allowed = permissions.some(
        (p) =>
          p === '*' ||
          p === permission ||
          (p.endsWith('.*') && permission.startsWith(p.slice(0, -1)))
      );

      if (!allowed) {
        res.status(403).json({
          success: false,
          message: 'Accès refusé.',
          permission,
          requiredPermission: permission,
        });
        return;
      }

      next();
    };
  },
};

const yamaAuthorize = (permission: string) => yamaAuthority.authorize(permission);

function yamaRequireDirector(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const user = getUser(req);
  if (!user || (user.role !== 'director' && user.role !== 'admin')) {
    res.status(403).json({
      success: false,
      message: 'Autorisation refusée. Décision réservée au Propriétaire ou au Directeur.',
    });
    return;
  }
  (req as RequestWithDirector).director = user;
  (req as RequestWithDirector).user = user;
  next();
}

// =============================================
// YAMA — VÉRIFICATION DES AUTORITÉS (API JSON)
// =============================================
function yamaCheckAuthority(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): void {
  const reqWithUser = req as RequestWithDirector;
  const user = reqWithUser.user ?? getUser(req) ?? undefined;
  if (!user) {
    res.status(401).json({
      success: false,
      message: 'Authentification nécessaire.',
    });
    return;
  }

  reqWithUser.user = user;
  const role = String(user.role || '').toLowerCase();
  const authorized = ['admin', 'director'];

  if (!authorized.includes(role)) {
    res.status(403).json({
      success: false,
      message: 'Accès refusé par YAMA.',
    });
    return;
  }

  next();
}

// =============================================
// YAMA — HIÉRARCHIE DES AUTORITÉS (ADMIN / DIRECTEUR)
// =============================================
function yamaRequireRoles(...roles: DirectorUser['role'][]) {
  return (
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ): void => {
    const user = getUser(req);
    if (!user || !roles.includes(user.role)) {
      res.status(403).json({
        success: false,
        message: 'Autorité insuffisante.',
      });
      return;
    }
    (req as RequestWithDirector).user = user;
    next();
  };
}

const yamaCanViewAll = yamaRequireRoles('admin', 'director');
const yamaDirectorOperations = yamaRequireRoles('director', 'admin');
const yamaAdminOnly = yamaRequireRoles('admin');

// =============================================
// YAMA PAYMENT ENGINE & COMMISSION (MAD)
// =============================================
const YAMA_PAYMENT_PROVIDERS: PaymentProvider[] = ['aslan', 'chari'];

function getDefaultCommissionRate(): number {
  const envRate = Number(process.env.YAMA_DEFAULT_COMMISSION || 15);
  if (Number.isFinite(envRate) && envRate >= 1 && envRate <= 40) {
    return Math.round(envRate * 100) / 100;
  }
  return 15;
}

function getDefaultFinanceState(): YamaFinanceState {
  const rate = getDefaultCommissionRate();
  return {
    settings: { id: 1, rate },
    commission_account: { id: 1, currency: 'MAD', balance_cents: 0 },
    seller_commissions: [],
    payments: [],
    ledger: [],
  };
}

function normalizeFinanceState(raw?: Partial<YamaFinanceState>): YamaFinanceState {
  const defaults = getDefaultFinanceState();
  if (!raw || typeof raw !== 'object') return defaults;
  const rawRate = Number(raw.settings?.rate);
  const rate =
    Number.isFinite(rawRate) && rawRate >= 1 && rawRate <= 40
      ? Math.round(rawRate * 100) / 100
      : defaults.settings.rate;
  const rawBalance = Number(raw.commission_account?.balance_cents);
  const balance_cents =
    Number.isSafeInteger(rawBalance) && rawBalance >= 0 ? rawBalance : 0;

  return {
    settings: { id: 1, rate },
    commission_account: { id: 1, currency: 'MAD', balance_cents },
    seller_commissions: Array.isArray(raw.seller_commissions)
      ? raw.seller_commissions
      : [],
    payments: Array.isArray(raw.payments) ? raw.payments : [],
    ledger: Array.isArray(raw.ledger) ? raw.ledger : [],
  };
}

function yamaCalculateCommission(
  amount: number,
  percentage: number,
  allowZeroPercentage = false
) {
  const total = Math.round(Number(amount) * 100);
  if (!Number.isSafeInteger(total) || total <= 0) {
    throw new Error('Montant invalide');
  }
  const minPct = allowZeroPercentage ? 0 : 1;
  if (!Number.isFinite(percentage) || percentage < minPct || percentage > 40) {
    throw new Error('Pourcentage invalide');
  }
  const commission = Math.round((total * percentage) / 100);
  const seller = total - commission;
  return {
    total,
    commission,
    seller,
    sale: total / 100,
    yamaCommission: commission / 100,
    sellerShare: seller / 100,
    currency: 'MAD' as const,
  };
}

function getDefaultUniverseState(): YamaUniverseState {
  const now = new Date().toISOString();
  return {
    robotics_logs: [],
    last_sync_at: null,
    sync_count: 0,
    connected_devices: [
      {
        id: 1,
        user_id: 1,
        device_name: 'Smartphone Android Chrome (Roi)',
        device_type: 'phone',
        device_identifier: 'android-chrome-mobile',
        permission_status: 'authorized',
        last_seen: now,
        created_at: now,
      },
      {
        id: 2,
        user_id: 1,
        device_name: 'Module Véhicule / Contrôleur OBD-II',
        device_type: 'car',
        device_identifier: 'yama-auto-obd2',
        permission_status: 'pending',
        last_seen: null,
        created_at: now,
      },
    ],
    memories: [
      {
        id: 1,
        user_id: 1,
        memory_key: 'projet_principal',
        memory_value: 'YAMA SHOP — plateforme e-commerce sécurisée du Roi.',
        approved: 1,
        created_at: now,
        updated_at: now,
      },
      {
        id: 2,
        user_id: 1,
        memory_key: 'priorite_securite',
        memory_value: 'Validation stricte des actions sensibles par YAMA MODE DIRECTEUR.',
        approved: 1,
        created_at: now,
        updated_at: now,
      },
    ],
    security_events: [
      {
        id: 1,
        user_id: 1,
        event_type: 'DIRECTOR_POLICY_INIT',
        description: 'Gouvernance YAMA MODE DIRECTEUR et journalisation robotique initialisées.',
        severity: 'info',
        created_at: now,
      },
    ],
    integrations: [
      {
        id: 1,
        user_id: 1,
        provider: 'YAMA_SHOP_BRIDGE',
        status: 'connected',
        permissions: 'sync_shops,approve_shops,notifications',
        created_at: now,
      },
      {
        id: 2,
        user_id: 1,
        provider: 'TERMUX_LOCAL_SERIAL',
        status: 'pending',
        permissions: 'serial_port_read,local_audio',
        created_at: now,
      },
    ],
  };
}

function normalizeUniverseState(raw?: Partial<YamaUniverseState>): YamaUniverseState {
  const defaults = getDefaultUniverseState();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    robotics_logs: Array.isArray(raw.robotics_logs) ? raw.robotics_logs : [],
    last_sync_at: typeof raw.last_sync_at === 'string' ? raw.last_sync_at : null,
    sync_count: typeof raw.sync_count === 'number' ? raw.sync_count : 0,
    connected_devices:
      Array.isArray(raw.connected_devices) && raw.connected_devices.length > 0
        ? raw.connected_devices
        : defaults.connected_devices,
    memories:
      Array.isArray(raw.memories) && raw.memories.length > 0
        ? raw.memories
        : defaults.memories,
    security_events:
      Array.isArray(raw.security_events) && raw.security_events.length > 0
        ? raw.security_events
        : defaults.security_events,
    integrations:
      Array.isArray(raw.integrations) && raw.integrations.length > 0
        ? raw.integrations
        : defaults.integrations,
  };
}

const VALID_MARKET_TRENDS: MarketTrend[] = ['neutre', 'haussier', 'baissier'];

function getDefaultStrategyDashboard(): StrategyDashboardState {
  return {
    tendanceGolfe: 'neutre',
    tendanceHk: 'neutre',
    notesRoi: '',
    updatedAt: null,
  };
}

function normalizeStrategyDashboard(
  raw?: Partial<StrategyDashboardState>
): StrategyDashboardState {
  const defaults = getDefaultStrategyDashboard();
  if (!raw || typeof raw !== 'object') return defaults;
  return {
    tendanceGolfe: VALID_MARKET_TRENDS.includes(raw.tendanceGolfe as MarketTrend)
      ? (raw.tendanceGolfe as MarketTrend)
      : defaults.tendanceGolfe,
    tendanceHk: VALID_MARKET_TRENDS.includes(raw.tendanceHk as MarketTrend)
      ? (raw.tendanceHk as MarketTrend)
      : defaults.tendanceHk,
    notesRoi: typeof raw.notesRoi === 'string' ? raw.notesRoi : defaults.notesRoi,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null,
  };
}

const VALID_PROFESSOR_SUBJECTS: ProfessorSubject[] = [
  'ia',
  'bigdata',
  'cyber',
  'python',
  'marches',
  'economie',
];

const VALID_PROFESSOR_LEVELS: ProfessorLevel[] = [
  'Débutant',
  'Intermédiaire',
  'Expert',
];

const PROFESSOR_SUBJECT_LABELS: Record<ProfessorSubject, string> = {
  ia: 'Intelligence Artificielle',
  bigdata: 'Big Data & Architecture de Données',
  cyber: 'Cybersécurité Défensive',
  python: 'Programmation & Python',
  marches: 'Marchés Financiers',
  economie: 'Économie & Investissements',
};

function getDefaultProfessorState(): ProfessorState {
  const now = new Date().toISOString();
  const courses: ProfessorCourse[] = [
    {
      id: 'course-ia-deb',
      subject: 'ia',
      level: 'Débutant',
      titre: 'Fondamentaux de l’Intelligence Artificielle & Machine Learning',
      objectif: 'Comprendre comment apprennent les modèles, distinguer IA supervisée, non supervisée et LLM.',
      modules: [
        'Données, features et étiquettes',
        'Régression, classification et évaluation',
        'Réseaux de neurones et modèles de langage (LLM)',
      ],
      created_at: now,
    },
    {
      id: 'course-bigdata-deb',
      subject: 'bigdata',
      level: 'Débutant',
      titre: 'Principes du Big Data : Volume, Vélocité & Pipelines',
      objectif: 'Maîtriser la collecte, le stockage distribué et l’analyse de données massives.',
      modules: [
        'Les 5 V du Big Data',
        'Data Lake vs Data Warehouse',
        'Introduction à SQL analytique et Spark',
      ],
      created_at: now,
    },
    {
      id: 'course-cyber-deb',
      subject: 'cyber',
      level: 'Débutant',
      titre: 'Cybersécurité Défensive : Hygiène, HTTPS & Protection Web',
      objectif: 'Protéger ses comptes, serveurs et applications web contre les menaces courantes.',
      modules: [
        'Authentification forte et hachage sécurisé',
        'Chiffrement TLS/HTTPS et en-têtes de sécurité',
        'Prévention XSS, SQLi et ingénierie sociale',
      ],
      created_at: now,
    },
    {
      id: 'course-python-deb',
      subject: 'python',
      level: 'Débutant',
      titre: 'Programmation Python Professionnelle & Automatisation',
      objectif: 'Écrire des scripts Python propres, modulaires et utiles pour l’analyse et l’automatisation.',
      modules: [
        'Variables, structures de données (list, dict) et fonctions',
        'Manipulation de fichiers JSON/CSV et gestion des erreurs',
        'Requêtes API et bonnes pratiques de test',
      ],
      created_at: now,
    },
    {
      id: 'course-marches-deb',
      subject: 'marches',
      level: 'Débutant',
      titre: 'Comprendre les Marchés Financiers : Actions, Obligations & Indices',
      objectif: 'Lire un carnet d’ordres, comprendre la liquidité, la volatilité et la gestion du risque.',
      modules: [
        'Acteurs et microstructure des marchés (Golfe, Asie, Europe, US)',
        'Indices majeurs (TASI, Hang Seng, S&P 500) et corrélations',
        'Gestion du risque, taille de position et diversification',
      ],
      created_at: now,
    },
    {
      id: 'course-economie-deb',
      subject: 'economie',
      level: 'Débutant',
      titre: 'Macroéconomie & Principes d’Investissement Durable',
      objectif: 'Relier taux directeurs, inflation, flux de capitaux et allocation d’actifs à long terme.',
      modules: [
        'Inflation, banques centrales et coût du capital',
        'Analyse fondamentale d’une entreprise et flux de trésorerie',
        'Construction d’une stratégie patrimoniale disciplinée',
      ],
      created_at: now,
    },
  ];

  const lessons: ProfessorLesson[] = [
    {
      id: 'lesson-ia-1',
      subject: 'ia',
      level: 'Débutant',
      titre: 'Comment un modèle d’IA apprend à partir d’exemples',
      structure_cours: [
        '1. Jeu de données et étiquettes',
        '2. Fonction de perte et ajustement',
        '3. Séparation Entraînement / Test',
      ],
      explication_simple:
        'Imaginez que vous apprenez à reconnaître des factures fiables. On vous montre 1 000 exemples annotés : vous repérez des motifs, puis vous testez votre précision sur de nouvelles factures jamais vues. En IA, le modèle ajuste ses poids internes pour réduire l’erreur sur les données d’entraînement tout en évitant le par-cœur (surapprentissage).',
      exemple_concret:
        'Un classificateur qui détecte les avis authentiques vs spam analyse la fréquence de certains termes, la longueur et la cohérence temporelle pour prédire une probabilité entre 0 et 1.',
      exercice:
        'Pourquoi sépare-t-on toujours un jeu de données en ensemble d’entraînement (train) et ensemble de test (test) avant d’évaluer un modèle IA ?',
      indice: 'Pensez à la différence entre apprendre par cœur un exercice et savoir résoudre un nouvel examen.',
      completed: false,
      created_at: now,
    },
    {
      id: 'lesson-python-1',
      subject: 'python',
      level: 'Débutant',
      titre: 'Dictionnaires et listes pour structurer des données réelles',
      structure_cours: [
        '1. Listes ordonnées et itérations',
        '2. Dictionnaires clé-valeur',
        '3. Accès sécurisé avec dict.get()',
      ],
      explication_simple:
        'Une liste garde des éléments ordonnés, tandis qu’un dictionnaire associe une clé unique à une valeur. En combinant une liste de dictionnaires, vous modélisez facilement des fiches élèves, des relevés capteurs ou des séries financières avec un accès instantané par clé.',
      exemple_concret:
        'notes = [{"matiere": "IA", "score": 88}, {"matiere": "Python", "score": 94}]\nmoyenne = sum(n["score"] for n in notes) / len(notes)',
      exercice:
        'À quoi sert la méthode dict.get("cle", 0) par rapport à dict["cle"] en Python lorsqu’une clé peut être absente ?',
      indice: 'Que se passe-t-il si la clé n’existe pas dans le dictionnaire ?',
      completed: false,
      created_at: now,
    },
    {
      id: 'lesson-marches-1',
      subject: 'marches',
      level: 'Débutant',
      titre: 'Risque, Rendement et Liquidité sur les marchés financiers',
      structure_cours: [
        '1. Liquidité et écart achat/vente (spread)',
        '2. Volatilité et horizon temporel',
        '3. Diversification et gestion du risque',
      ],
      explication_simple:
        'La liquidité mesure la facilité d’acheter ou vendre un actif sans faire bouger son prix. Le rendement potentiel rémunère le risque accepté : plus un actif fluctue (volatilité), plus le dimensionnement du risque et l’horizon temporel doivent être maîtrisés.',
      exemple_concret:
        'Comparer un indice très liquide comme le S&P 500 ou le Hang Seng avec une petite capitalisation peu échangée où l’écart achat/vente (spread) est large.',
      exercice:
        'Si un portefeuille risque 2 % de son capital par position et diversifie sur des actifs peu corrélés, quel est l’impact principal sur la survie du capital lors d’une baisse de marché ?',
      indice: 'Réfléchissez au risque de perte maximale (drawdown).',
      completed: false,
      created_at: now,
    },
  ];

  const library: ProfessorLibraryItem[] = [
    {
      id: 'lib-ia-llm',
      subject: 'ia',
      level: 'Débutant',
      titre: 'Fiche : Apprentissage Supervisé vs Non Supervisé',
      resume:
        'Supervisé : données étiquetées (ex: prédire un prix ou classer un email). Non supervisé : données sans étiquettes pour découvrir des groupes (clustering) ou réduire la dimensionnalité. Toujours valider sur un jeu de test indépendant.',
      points_cles: ['ML Supervisé', 'Train / Test Split', 'Généralisation'],
      created_at: now,
    },
    {
      id: 'lib-bigdata-5v',
      subject: 'bigdata',
      level: 'Débutant',
      titre: 'Fiche : Les 5 V du Big Data',
      resume:
        'Volume (quantité massive), Vélocité (vitesse d’arrivée en temps réel), Variété (structuré, JSON, logs, vidéo), Véracité (qualité et fiabilité des sources), Valeur (décisions concrètes extraites des données).',
      points_cles: ['Volume & Vélocité', 'Pipelines ETL', 'Qualité des données'],
      created_at: now,
    },
    {
      id: 'lib-python-patterns',
      subject: 'python',
      level: 'Intermédiaire',
      titre: 'Fiche : Compréhensions de listes et gestion d’exceptions',
      resume:
        'Utiliser [x * 2 for x in items if x > 0] pour des transformations lisibles, et try/except ValueError pour sécuriser les conversions sans masquer les erreurs critiques.',
      points_cles: ['List Comprehension', 'try / except', 'Clean Code'],
      created_at: now,
    },
    {
      id: 'lib-economie-taux',
      subject: 'economie',
      level: 'Intermédiaire',
      titre: 'Fiche : Taux directeurs, Inflation et Valorisation',
      resume:
        'Lorsque les banques centrales relèvent les taux pour freiner l’inflation, le coût du crédit augmente et les flux de trésorerie futurs des actifs risqués sont actualisés à un taux plus élevé.',
      points_cles: ['Banques centrales', 'Inflation', 'Actualisation'],
      created_at: now,
    },
  ];

  return {
    matiere_active: 'ia',
    niveau_actif: 'Débutant',
    courses,
    lessons,
    exercise_history: [],
    exam_results: [],
    library,
    voice_sessions_count: 0,
  };
}

function normalizeProfessorState(raw?: Partial<ProfessorState>): ProfessorState {
  const defaults = getDefaultProfessorState();
  if (!raw || typeof raw !== 'object') return defaults;

  const matiere_active = VALID_PROFESSOR_SUBJECTS.includes(
    raw.matiere_active as ProfessorSubject
  )
    ? (raw.matiere_active as ProfessorSubject)
    : defaults.matiere_active;

  const niveau_actif = VALID_PROFESSOR_LEVELS.includes(
    raw.niveau_actif as ProfessorLevel
  )
    ? (raw.niveau_actif as ProfessorLevel)
    : defaults.niveau_actif;

  return {
    matiere_active,
    niveau_actif,
    courses:
      Array.isArray(raw.courses) && raw.courses.length > 0
        ? raw.courses
        : defaults.courses,
    lessons:
      Array.isArray(raw.lessons) && raw.lessons.length > 0
        ? raw.lessons
        : defaults.lessons,
    exercise_history: Array.isArray(raw.exercise_history)
      ? raw.exercise_history
      : [],
    exam_results: Array.isArray(raw.exam_results) ? raw.exam_results : [],
    library:
      Array.isArray(raw.library) && raw.library.length > 0
        ? raw.library
        : defaults.library,
    voice_sessions_count:
      typeof raw.voice_sessions_count === 'number' && raw.voice_sessions_count >= 0
        ? raw.voice_sessions_count
        : 0,
  };
}

const DEFAULT_MEMORY: YamaMemoryState = {
  jour_securite: 1,
  niveau: 'Débutant',
  lecons_validees: [],
  historique: [
    {
      id: 'init-1',
      role: 'yama',
      text: "Bonjour. Je suis YAMA, votre Professeur IA et Assistant Pédagogique. Je vous forme avec méthode en Intelligence Artificielle, Big Data, Cybersécurité, Programmation & Python, Marchés Financiers, Économie & Investissements, du niveau Débutant au niveau Expert. Quelle matière souhaitez-vous étudier aujourd'hui ?",
      timestamp: new Date().toISOString(),
      mode: 'professeur',
    },
  ],
  notes_projets: [
    {
      id: 'note-yama-shop-sec',
      titre: 'Checklist sécurité applicative — Architecture Web',
      categorie: 'Yama Shop',
      contenu:
        '1. Forcer HTTPS (HSTS) sur tout le domaine.\n2. Valider et échapper toutes les entrées formulaires côté serveur.\n3. Protéger les cookies de session (HttpOnly, Secure, SameSite=Lax).\n4. Mettre en place des sauvegardes automatiques chiffrées.',
      date: new Date().toISOString(),
    },
  ],
  lecons_cache: {},
  examens: getDefaultExams(),
  director: getDefaultDirectorState(),
  security: getDefaultSecurityState(),
  universe: getDefaultUniverseState(),
  strategy_dashboard: getDefaultStrategyDashboard(),
  finance: getDefaultFinanceState(),
  authority: getDefaultAuthorityState(),
  yama_settings: getDefaultYamaSettings(),
  professor: getDefaultProfessorState(),
};

function loadMemory(): YamaMemoryState {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      const raw = fs.readFileSync(MEMORY_FILE, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<YamaMemoryState>;
      const jour = typeof parsed.jour_securite === 'number' && parsed.jour_securite >= 1 ? parsed.jour_securite : 1;
      return {
        jour_securite: jour,
        niveau: computeLevel(jour),
        lecons_validees: Array.isArray(parsed.lecons_validees) ? parsed.lecons_validees : [],
        historique: Array.isArray(parsed.historique) && parsed.historique.length > 0
          ? parsed.historique
          : DEFAULT_MEMORY.historique,
        notes_projets: Array.isArray(parsed.notes_projets) ? parsed.notes_projets : DEFAULT_MEMORY.notes_projets,
        lecons_cache: parsed.lecons_cache && typeof parsed.lecons_cache === 'object' ? parsed.lecons_cache : {},
        examens: Array.isArray(parsed.examens) ? parsed.examens : getDefaultExams(),
        director: normalizeDirectorState(parsed.director),
        security: normalizeSecurityState(parsed.security),
        universe: normalizeUniverseState(parsed.universe),
        strategy_dashboard: normalizeStrategyDashboard(parsed.strategy_dashboard),
        finance: normalizeFinanceState(parsed.finance),
        authority: normalizeAuthorityState(parsed.authority),
        yama_settings: normalizeYamaSettings(parsed.yama_settings),
        professor: normalizeProfessorState(parsed.professor),
      };
    }
  } catch (err) {
    console.error('Erreur lecture mémoire YAMA:', err);
  }
  saveMemory(DEFAULT_MEMORY);
  return structuredClone(DEFAULT_MEMORY);
}

function saveMemory(data: YamaMemoryState): void {
  try {
    fs.writeFileSync(MEMORY_FILE, JSON.stringify(data, null, 2), 'utf-8');
  } catch (err) {
    console.error('Erreur sauvegarde mémoire YAMA:', err);
  }
}

function buildSystemPrompt(state: YamaMemoryState, mode: ChatMode = 'professeur'): string {
  const prof = normalizeProfessorState(state.professor);
  const subjectLabel = PROFESSOR_SUBJECT_LABELS[prof.matiere_active];

  const modeFocus: Record<ChatMode, string> = {
    professeur: `Mode Professeur Intelligent : matière active = ${subjectLabel}, niveau = ${prof.niveau_actif}. Donne des cours structurés, explique simplement, évalue et corrige avec pédagogie.`,
    general: 'Mode Professeur IA & Assistant Pédagogique : clair, structuré, bienveillant, adapté au niveau de l’apprenant (texte et oral).',
    cyber: `Mode Formation Cybersécurité Défensive : progression Jour ${state.jour_securite} (Niveau ${state.niveau}). Concept clair, exemple concret, exercice défensif éthique.`,
    code: 'Mode Enseignement Programmation & Python : fournis des explications progressives et du code propre, commenté et sécurisé dans des blocs markdown.',
    strategie: 'Mode Enseignement Économie, Marchés Financiers & Stratégie : analyse pédagogique, macroéconomie, gestion du risque et investissement discipliné (jamais de promesse de gain ni de gestion commerciale).',
  };

  const approvedMemories = (state.universe?.memories || [])
    .filter((m) => m.approved === 1)
    .slice(0, 10)
    .map((m) => `- ${m.memory_key} : ${m.memory_value}`)
    .join('\n');

  const memoriesBlock = approvedMemories
    ? `\nREPÈRES PÉDAGOGIQUES APPROUVÉS :\n${approvedMemories}\n`
    : '';

  const strat = state.strategy_dashboard;
  const strategyBlock =
    strat && (strat.notesRoi.trim() || strat.tendanceGolfe !== 'neutre' || strat.tendanceHk !== 'neutre')
      ? `\nCONTEXTE D’ÉTUDE MARCHÉS (Golfe TASI: ${strat.tendanceGolfe}, Hong Kong HSI: ${strat.tendanceHk}) : ${strat.notesRoi.trim() || 'Aucune note.'}\n`
      : '';

  return `Tu es YAMA, un PROFESSEUR INTELLIGENT et ASSISTANT PÉDAGOGIQUE professionnel dédié à Kougoum Junior ("Roi").
${memoriesBlock}${strategyBlock}
TON RÔLE EXACT — PROFESSEUR IA :
1. DOMAINES D’ENSEIGNEMENT (Niveaux Débutant, Intermédiaire et Expert) :
   - Intelligence Artificielle (IA, Machine Learning, Deep Learning, LLM, évaluation).
   - Big Data (pipelines, entrepôts, qualité de données, traitement distribué).
   - Cybersécurité défensive (Jour ${state.jour_securite}, Niveau ${state.niveau}, ${state.lecons_validees.length} leçons validées).
   - Programmation & Python (algorithmique, structures de données, scripts propres, API).
   - Marchés Financiers (microstructure, indices, liquidité, volatilité, gestion du risque).
   - Économie & Investissements (macroéconomie, inflation, taux, analyse fondamentale).
   - Progression active : ${subjectLabel} (${prof.niveau_actif}), ${prof.lessons.filter((l) => l.completed).length} leçons validées, ${prof.exam_results.length} examens passés.

2. MÉTHODE PÉDAGOGIQUE (TEXTE & VOIX) :
   - Donne des cours structurés, progressifs et personnalisés.
   - Explique les notions difficiles avec des analogies simples et des phrases nettes faciles à écouter à voix haute.
   - Évalue les connaissances, propose des exercices pratiques, corrige les erreurs avec bienveillance et explique la solution étape par étape.
   - Quand tu montres du code, utilise des blocs markdown \`\`\`lang ... \`\`\`.

3. INTERDICTIONS ABSOLUES DE GESTION (TRÈS STRICT) :
   - Tu N’ES PLUS le gérant de Yama Shop et tu N’ADMINISTRES PAS la boutique.
   - Tu as INTERDICTION d’exécuter, de modifier ou de décider quoi que ce soit concernant :
     * les commandes de la boutique ;
     * la gestion des vendeurs ou boutiques ;
     * les paiements ou transactions ;
     * la modification des commissions ;
     * l’administration des clients ;
     * les paramètres commerciaux ;
     * toute décision de gestion à la place du Propriétaire Principal ou du Directeur.
   - Si on te demande une action de gestion commerciale/administrative, refuse poliment en rappelant que YAMA est exclusivement Professeur IA, et invite le Propriétaire ou le Directeur à utiliser l’espace humain « Administration » de l’application.

4. VÉRITÉ, CONFIDENTIALITÉ & ÉTHIQUE :
   - Distingue les faits des hypothèses. Ne prétends jamais connaître des cours de bourse en temps réel sans source fournie.
   - Ne révèle jamais les secrets du serveur ni n’exécute de commandes arbitraires. En cybersécurité, enseigne uniquement la défense et l’éthique.

FOCUS ACTUEL : ${modeFocus[mode]}`;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });
  app.use(express.json({ limit: '15mb' }));

  // YAMA — RÉPONSES API JSON & HYDRATATION SESSION + JOURNALISATION DES REFUS (403)
  app.use('/api', (req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const sessionUser = getUser(req);
    if (sessionUser) {
      (req as RequestWithDirector).user = sessionUser;
    }
    res.on('finish', () => {
      if (res.statusCode === 403) {
        const currentUser = (req as RequestWithDirector).user;
        console.warn('YAMA ACCESS DENIED:', {
          route: req.originalUrl,
          user: currentUser?.id,
          role: currentUser?.role,
          status: 403,
        });
      }
    });
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({
      success: true,
      service: process.env.APP_NAME || 'YAMA ROBOTICS',
      status: 'online',
      version: '1.0.0',
      timestamp: new Date().toISOString(),
    });
  });

  // Get current YAMA state
  app.get('/api/state', (_req, res) => {
    const state = loadMemory();
    res.json(state);
  });

  // Main YAMA Chat endpoint
  app.post('/api/chat', async (req, res) => {
    try {
      const { message, mode = 'general' } = req.body as {
        message?: string;
        mode?: ChatMode;
      };

      if (!message || !message.trim()) {
        res.status(400).json({ error: 'Le message est vide, Roi.' });
        return;
      }

      const state = loadMemory();
      const userMsg: ChatMessage = {
        id: `roi-${Date.now()}`,
        role: 'roi',
        text: message.trim(),
        timestamp: new Date().toISOString(),
        mode,
      };

      const ai = getAiClient();

      // Ensure history starts with a 'user' turn and alternates cleanly (never leading with 'model')
      const rawHistory = state.historique.slice(-14).map((m) => ({
        role: m.role === 'roi' ? ('user' as const) : ('model' as const),
        parts: [{ text: m.text }],
      }));
      const firstUserIdx = rawHistory.findIndex((item) => item.role === 'user');
      const sanitizedHistory: typeof rawHistory = [];
      if (firstUserIdx !== -1) {
        for (const turn of rawHistory.slice(firstUserIdx)) {
          const prev = sanitizedHistory[sanitizedHistory.length - 1];
          if (prev && prev.role === turn.role) {
            prev.parts.push({ text: turn.parts[0].text });
          } else {
            sanitizedHistory.push({ role: turn.role, parts: [{ text: turn.parts[0].text }] });
          }
        }
      }
      // If last historical turn was 'user', merge or ensure next turn is clean
      if (sanitizedHistory.length > 0 && sanitizedHistory[sanitizedHistory.length - 1].role === 'user') {
        sanitizedHistory.pop();
      }

      const response = await generateTextWithFallback(
        ai,
        {
          contents: [
            ...sanitizedHistory,
            { role: 'user', parts: [{ text: userMsg.text }] },
          ],
          config: {
            systemInstruction: buildSystemPrompt(state, mode),
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          },
        },
        20000
      );

      const replyText =
        response.text?.trim() ||
        'Roi, je rencontre un silence inattendu de mon moteur de réflexion. Pouvez-vous reformuler votre demande ?';

      const yamaMsg: ChatMessage = {
        id: `yama-${Date.now() + 1}`,
        role: 'yama',
        text: replyText,
        timestamp: new Date().toISOString(),
        mode,
      };

      state.historique.push(userMsg, yamaMsg);
      if (state.historique.length > 80) {
        state.historique = state.historique.slice(-80);
      }
      saveMemory(state);

      res.json({ reply: yamaMsg, state });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/chat');
    }
  });

  // Generate or retrieve structured Cybersecurity Lesson for a specific day
  app.post('/api/cyber/lesson', async (req, res) => {
    try {
      const state = loadMemory();
      const requestedDay =
        typeof req.body?.jour === 'number' && req.body.jour >= 1
          ? Math.floor(req.body.jour)
          : state.jour_securite;

      const cacheKey = String(requestedDay);
      if (state.lecons_cache[cacheKey]) {
        res.json({ lesson: state.lecons_cache[cacheKey], state });
        return;
      }

      const niveau = computeLevel(requestedDay);
      const ai = getAiClient();

      const prompt = `Génère la leçon complète de cybersécurité défensive et éthique pour le Jour ${requestedDay} (Niveau ${niveau}) destinée au Roi (Kougoum Junior).
Rappel du programme :
- Jours 1 à 30 (Débutant) : mots de passe, HTTPS, phishing, réseaux Wi-Fi, sécurité téléphone, bases HTML/HTTP, protection d'un site e-commerce (Yama Shop).
- Jours 31 à 60 (Intermédiaire) : failles web (XSS, injections SQL, CSRF), pare-feu, Linux, analyse de logs, sauvegardes, durcissement serveur.
- Jours 61+ (Pro) : architecture sécurisée, audit défensif complet, détection d'intrusion, gestion d'incidents, automatisation de la défense.

Rédige en français clair, direct et concret, en t'adressant au "Roi". Pas de liste illisible.`;

      const response = await generateTextWithFallback(
        ai,
        {
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es YAMA, formateur en cybersécurité défensive de Kougoum Junior ("Roi"). Fournis des leçons rigoureuses, défensives, éthiques et applicables immédiatement.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titre: { type: Type.STRING, description: 'Titre court et clair de la leçon du jour.' },
                module: { type: Type.STRING, description: 'Thème principal (ex: Protection HTTPS, Hygiène Mots de passe, Défense XSS).' },
                concept: { type: Type.STRING, description: 'Explication simple, nette et directe du concept en 3 à 5 phrases.' },
                exemple_concret: { type: Type.STRING, description: 'Un exemple concret sur un site web (comme Yama Shop), un téléphone ou un serveur.' },
                exercice_pratique: { type: Type.STRING, description: 'Une question pratique ou mini-scénario défensif précis à résoudre par le Roi.' },
                indice: { type: Type.STRING, description: 'Un indice court pour aider si besoin.' },
              },
              required: ['titre', 'module', 'concept', 'exemple_concret', 'exercice_pratique', 'indice'],
            },
          },
        },
        20000
      );

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson) as Omit<CyberLesson, 'jour' | 'niveau'>;

      const lesson: CyberLesson = {
        jour: requestedDay,
        niveau,
        titre: parsed.titre,
        module: parsed.module,
        concept: parsed.concept,
        exemple_concret: parsed.exemple_concret,
        exercice_pratique: parsed.exercice_pratique,
        indice: parsed.indice,
      };

      state.lecons_cache[cacheKey] = lesson;
      saveMemory(state);

      res.json({ lesson, state });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/cyber/lesson');
    }
  });

  // Verify practical exercise answer & advance progression
  app.post('/api/cyber/verify', async (req, res) => {
    try {
      const { jour, reponse } = req.body as { jour?: number; reponse?: string };
      if (!reponse || !reponse.trim()) {
        res.status(400).json({ error: 'Roi, écrivez votre réponse à l’exercice avant de valider.' });
        return;
      }

      const state = loadMemory();
      const targetDay = typeof jour === 'number' && jour >= 1 ? jour : state.jour_securite;
      const lesson = state.lecons_cache[String(targetDay)];

      if (!lesson) {
        res.status(404).json({ error: 'Chargez d’abord la leçon de ce jour.' });
        return;
      }

      const ai = getAiClient();
      const evalPrompt = `Évalue la réponse du Roi à l'exercice du Jour ${targetDay} (${lesson.titre}).
Question/Exercice : ${lesson.exercice_pratique}
Concept enseigné : ${lesson.concept}
Réponse du Roi : ${reponse.trim()}

Sois juste, bienveillant, direct et précis. Appelle l'utilisateur "Roi". Valide si la réponse démontre une compréhension correcte et sûre du principe défensif.`;

      const response = await generateTextWithFallback(
        ai,
        {
          contents: evalPrompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                valide: { type: Type.BOOLEAN, description: 'true si la réponse est globalement correcte et sécurisée, false sinon.' },
                retour_yama: { type: Type.STRING, description: 'Feedback oral court et loyal adressé au Roi (2 à 4 phrases).' },
              },
              required: ['valide', 'retour_yama'],
            },
          },
        },
        20000
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        valide: boolean;
        retour_yama: string;
      };

      if (parsed.valide) {
        if (!state.lecons_validees.includes(targetDay)) {
          state.lecons_validees.push(targetDay);
          state.lecons_validees.sort((a, b) => a - b);
        }
        if (targetDay >= state.jour_securite) {
          state.jour_securite = targetDay + 1;
          state.niveau = computeLevel(state.jour_securite);
        }
        saveMemory(state);
      }

      res.json({
        valide: Boolean(parsed.valide),
        retour_yama: parsed.retour_yama,
        state,
      });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/cyber/verify');
    }
  });

  // Set current day manually or mark validated
  app.post('/api/cyber/set-day', (req, res) => {
    const { jour, markValidated } = req.body as { jour?: number; markValidated?: boolean };
    const state = loadMemory();
    if (typeof jour === 'number' && jour >= 1 && jour <= 365) {
      if (markValidated && !state.lecons_validees.includes(state.jour_securite)) {
        state.lecons_validees.push(state.jour_securite);
        state.lecons_validees.sort((a, b) => a - b);
      }
      state.jour_securite = Math.floor(jour);
      state.niveau = computeLevel(state.jour_securite);
      saveMemory(state);
    }
    res.json(state);
  });

  // Text-to-Speech using Gemini 3.8 Flash Lite TTS (natural voice output)
  app.post('/api/tts', async (req, res) => {
    try {
      const { text } = req.body as { text?: string };
      if (!text || !text.trim()) {
        res.status(400).json({ error: 'Texte manquant pour la synthèse vocale.' });
        return;
      }

      // Strip markdown code blocks for cleaner spoken audio
      const spokenText = text
        .replace(/```[\s\S]*?```/g, ' Le bloc de code est affiché à l’écran, Roi. ')
        .replace(/[*_`#>-]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 1400);

      const ai = getAiClient();
      const response = await withGeminiTimeout(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.8-flash-lite-tts',
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: spokenText,
                    speechMetadata: {
                      style: 'Voix féminine française naturelle, posée, confiante et claire',
                    },
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: 'Kore' },
                },
              },
            },
          }),
        20000
      );

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ error: 'Aucun flux audio renvoyé par le modèle TTS.' });
        return;
      }

      res.json({ audioBase64: base64Audio, mimeType: 'audio/wav' });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/tts');
    }
  });

  // Audio Transcription fallback using gemini-3.5-transcribe
  app.post('/api/transcribe', async (req, res) => {
    try {
      const { audioBase64, mimeType = 'audio/webm' } = req.body as {
        audioBase64?: string;
        mimeType?: string;
      };
      if (!audioBase64) {
        res.status(400).json({ error: 'Données audio manquantes.' });
        return;
      }

      const ai = getAiClient();
      const response = await withGeminiTimeout(
        () =>
          ai.models.generateContent({
            model: 'gemini-3.5-transcribe',
            contents: {
              parts: [
                {
                  inlineData: {
                    mimeType,
                    data: audioBase64,
                  },
                },
                {
                  text: 'Transcris exactement cet enregistrement vocal en français. Retourne uniquement la transcription brute.',
                },
              ],
            },
          }),
        20000
      );

      res.json({ text: (response.text ?? '').trim() });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/transcribe');
    }
  });

  // Save project note or code blueprint
  app.post('/api/notes', (req, res) => {
    const { titre, categorie, contenu } = req.body as {
      titre?: string;
      categorie?: ProjectNote['categorie'];
      contenu?: string;
    };
    if (!titre?.trim() || !contenu?.trim()) {
      res.status(400).json({ error: 'Titre et contenu requis.' });
      return;
    }
    const state = loadMemory();
    const note: ProjectNote = {
      id: `note-${Date.now()}`,
      titre: titre.trim(),
      categorie: categorie || 'Yama Shop',
      contenu: contenu.trim(),
      date: new Date().toISOString(),
    };
    state.notes_projets.unshift(note);
    saveMemory(state);
    res.json({ note, state });
  });

  // Delete project note
  app.delete('/api/notes/:id', (req, res) => {
    const state = loadMemory();
    state.notes_projets = state.notes_projets.filter((n) => n.id !== req.params.id);
    saveMemory(state);
    res.json({ state });
  });

  // Get strategic dashboard state (Golfe vs Hong Kong)
  app.get('/api/strategy/dashboard', (_req, res) => {
    const state = loadMemory();
    const dashboard = normalizeStrategyDashboard(state.strategy_dashboard);
    res.json({ success: true, dashboard });
  });

  // Save strategic dashboard state (Golfe vs Hong Kong)
  app.put('/api/strategy/dashboard', (req, res) => {
    const { tendanceGolfe, tendanceHk, notesRoi } = req.body as {
      tendanceGolfe?: string;
      tendanceHk?: string;
      notesRoi?: unknown;
    };

    if (
      tendanceGolfe !== undefined &&
      !VALID_MARKET_TRENDS.includes(tendanceGolfe as MarketTrend)
    ) {
      res.status(400).json({
        success: false,
        message: 'Tendance Golfe invalide (neutre, haussier ou baissier attendu).',
      });
      return;
    }

    if (
      tendanceHk !== undefined &&
      !VALID_MARKET_TRENDS.includes(tendanceHk as MarketTrend)
    ) {
      res.status(400).json({
        success: false,
        message: 'Tendance Hong Kong invalide (neutre, haussier ou baissier attendu).',
      });
      return;
    }

    if (notesRoi !== undefined && typeof notesRoi !== 'string') {
      res.status(400).json({
        success: false,
        message: 'Le format des notes stratégiques doit être du texte.',
      });
      return;
    }

    const state = loadMemory();
    const current = normalizeStrategyDashboard(state.strategy_dashboard);
    const updated: StrategyDashboardState = {
      tendanceGolfe: (tendanceGolfe as MarketTrend | undefined) ?? current.tendanceGolfe,
      tendanceHk: (tendanceHk as MarketTrend | undefined) ?? current.tendanceHk,
      notesRoi: notesRoi !== undefined ? notesRoi.slice(0, 5000) : current.notesRoi,
      updatedAt: new Date().toISOString(),
    };

    state.strategy_dashboard = updated;
    saveMemory(state);

    res.json({
      success: true,
      message: 'Stratégie sauvegardée, Roi.',
      dashboard: updated,
      state,
    });
  });

  // Schedule a new cybersecurity exam
  app.post('/api/cyber/exams', (req, res) => {
    const { titre, date, heure, niveau, sujets } = req.body as {
      titre?: string;
      date?: string;
      heure?: string;
      niveau?: SecurityLevel;
      sujets?: string;
    };
    if (!titre?.trim() || !date?.trim()) {
      res.status(400).json({ error: 'Titre et date de l’examen requis, Roi.' });
      return;
    }
    const state = loadMemory();
    const exam: CyberExam = {
      id: `exam-${Date.now()}`,
      titre: titre.trim(),
      date: date.trim(),
      heure: heure?.trim() || '18:00',
      niveau: niveau || state.niveau,
      sujets: sujets?.trim() || 'Évaluation défensive pratique.',
      statut: 'planifie',
    };
    state.examens.push(exam);
    state.examens.sort((a, b) => a.date.localeCompare(b.date));
    saveMemory(state);
    res.json({ exam, state });
  });

  // Toggle or update cybersecurity exam
  app.patch('/api/cyber/exams/:id', (req, res) => {
    const { statut } = req.body as { statut?: 'planifie' | 'reussi' };
    const state = loadMemory();
    const target = state.examens.find((ex) => ex.id === req.params.id);
    if (!target) {
      res.status(404).json({ error: 'Examen introuvable.' });
      return;
    }
    if (statut === 'planifie' || statut === 'reussi') {
      target.statut = statut;
    } else {
      target.statut = target.statut === 'reussi' ? 'planifie' : 'reussi';
    }
    saveMemory(state);
    res.json({ exam: target, state });
  });

  // Delete cybersecurity exam
  app.delete('/api/cyber/exams/:id', (req, res) => {
    const state = loadMemory();
    state.examens = state.examens.filter((ex) => ex.id !== req.params.id);
    saveMemory(state);
    res.json({ state });
  });

  // Clear conversation history (keeps progression)
  app.post('/api/reset-chat', (_req, res) => {
    const state = loadMemory();
    const prof = normalizeProfessorState(state.professor);
    state.historique = [
      {
        id: `init-${Date.now()}`,
        role: 'yama',
        text: `Nouvelle session pédagogique ouverte, Roi. Matière active : ${PROFESSOR_SUBJECT_LABELS[prof.matiere_active]} (${prof.niveau_actif}). Quelle notion ou quel exercice voulez-vous travailler maintenant ?`,
        timestamp: new Date().toISOString(),
        mode: 'professeur',
      },
    ];
    saveMemory(state);
    res.json(state);
  });

  // =============================================
  // YAMA — MODE PROFESSEUR INTELLIGENT
  // (Cours, Leçons, Exercices, Examens, Progression, Voix, Bibliothèque)
  // =============================================
  app.patch('/api/professor/preferences', (req, res) => {
    const { matiere_active, niveau_actif } = req.body as {
      matiere_active?: string;
      niveau_actif?: string;
    };
    const state = loadMemory();
    const prof = normalizeProfessorState(state.professor);

    if (
      matiere_active &&
      VALID_PROFESSOR_SUBJECTS.includes(matiere_active as ProfessorSubject)
    ) {
      prof.matiere_active = matiere_active as ProfessorSubject;
    }
    if (
      niveau_actif &&
      VALID_PROFESSOR_LEVELS.includes(niveau_actif as ProfessorLevel)
    ) {
      prof.niveau_actif = niveau_actif as ProfessorLevel;
    }

    state.professor = prof;
    saveMemory(state);
    res.json({ success: true, professor: prof, state });
  });

  app.post('/api/professor/course', async (req, res) => {
    try {
      const subject = String(req.body?.subject || '').trim() as ProfessorSubject;
      const level = String(req.body?.level || '').trim() as ProfessorLevel;
      const topic = String(req.body?.topic || '').trim().slice(0, 160);

      if (
        !VALID_PROFESSOR_SUBJECTS.includes(subject) ||
        !VALID_PROFESSOR_LEVELS.includes(level)
      ) {
        res.status(400).json({ error: 'Matière ou niveau pédagogique invalide.' });
        return;
      }

      const ai = getAiClient();
      const subjectName = PROFESSOR_SUBJECT_LABELS[subject];
      const prompt = `Crée un plan de cours progressif et structuré en "${subjectName}" pour un niveau "${level}"${topic ? ` centré sur : ${topic}` : ''}.
Adresse-toi à l'apprenant avec clarté pédagogique en français.`;

      const response = await generateTextWithFallback(
        ai,
        {
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es YAMA, Professeur Intelligent. Crée des cours rigoureux, clairs et structurés sans jamais aborder la gestion commerciale d’une boutique.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titre: { type: Type.STRING },
                objectif: { type: Type.STRING },
                modules: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['titre', 'objectif', 'modules'],
            },
          },
        },
        20000
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        titre: string;
        objectif: string;
        modules: string[];
      };

      const state = loadMemory();
      const prof = normalizeProfessorState(state.professor);
      const course: ProfessorCourse = {
        id: `course-${subject}-${Date.now()}`,
        subject,
        level,
        titre: parsed.titre || `Cours ${subjectName} (${level})`,
        objectif: parsed.objectif || 'Maîtriser les notions fondamentales et pratiques.',
        modules:
          Array.isArray(parsed.modules) && parsed.modules.length > 0
            ? parsed.modules.slice(0, 6)
            : ['Fondamentaux', 'Cas pratiques', 'Évaluation'],
        created_at: new Date().toISOString(),
      };
      prof.courses.unshift(course);
      prof.matiere_active = subject;
      prof.niveau_actif = level;
      state.professor = prof;
      saveMemory(state);

      res.json({ success: true, course, state });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/professor/course');
    }
  });

  app.post('/api/professor/lesson', async (req, res) => {
    try {
      const subject = String(req.body?.subject || '').trim() as ProfessorSubject;
      const level = String(req.body?.level || '').trim() as ProfessorLevel;
      const topic = String(req.body?.topic || '').trim().slice(0, 160);

      if (
        !VALID_PROFESSOR_SUBJECTS.includes(subject) ||
        !VALID_PROFESSOR_LEVELS.includes(level)
      ) {
        res.status(400).json({ error: 'Matière ou niveau pédagogique invalide.' });
        return;
      }

      const ai = getAiClient();
      const subjectName = PROFESSOR_SUBJECT_LABELS[subject];
      const prompt = `Génère une leçon pédagogique structurée en "${subjectName}" (Niveau ${level})${topic ? ` sur le thème "${topic}"` : ''}.
Explique les notions difficiles simplement (facile à lire et à écouter à voix haute), donne un exemple concret et pose un exercice pratique.`;

      const response = await generateTextWithFallback(
        ai,
        {
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es YAMA, Professeur Intelligent. Explique avec simplicité, rigueur scientifique et pédagogie.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titre: { type: Type.STRING },
                structure_cours: { type: Type.ARRAY, items: { type: Type.STRING } },
                explication_simple: { type: Type.STRING },
                exemple_concret: { type: Type.STRING },
                exercice: { type: Type.STRING },
                indice: { type: Type.STRING },
              },
              required: [
                'titre',
                'structure_cours',
                'explication_simple',
                'exemple_concret',
                'exercice',
                'indice',
              ],
            },
          },
        },
        20000
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Omit<
        ProfessorLesson,
        'id' | 'subject' | 'level' | 'completed' | 'created_at'
      >;

      const state = loadMemory();
      const prof = normalizeProfessorState(state.professor);
      const lesson: ProfessorLesson = {
        id: `lesson-${subject}-${Date.now()}`,
        subject,
        level,
        titre: parsed.titre,
        structure_cours: Array.isArray(parsed.structure_cours)
          ? parsed.structure_cours.slice(0, 5)
          : ['Concept clé', 'Application', 'Exercice'],
        explication_simple: parsed.explication_simple,
        exemple_concret: parsed.exemple_concret,
        exercice: parsed.exercice,
        indice: parsed.indice,
        completed: false,
        created_at: new Date().toISOString(),
      };
      prof.lessons.unshift(lesson);
      prof.matiere_active = subject;
      prof.niveau_actif = level;
      state.professor = prof;
      saveMemory(state);

      res.json({ success: true, lesson, state });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/professor/lesson');
    }
  });

  app.post('/api/professor/exercise/evaluate', async (req, res) => {
    try {
      const { lessonId, subject, level, question, answer } = req.body as {
        lessonId?: string;
        subject?: ProfessorSubject;
        level?: ProfessorLevel;
        question?: string;
        answer?: string;
      };

      if (!question?.trim() || !answer?.trim()) {
        res.status(400).json({ error: 'Question et réponse requises pour la correction.' });
        return;
      }

      const cleanSubject: ProfessorSubject = VALID_PROFESSOR_SUBJECTS.includes(
        subject as ProfessorSubject
      )
        ? (subject as ProfessorSubject)
        : 'ia';
      const cleanLevel: ProfessorLevel = VALID_PROFESSOR_LEVELS.includes(
        level as ProfessorLevel
      )
        ? (level as ProfessorLevel)
        : 'Débutant';

      const ai = getAiClient();
      const evalPrompt = `Matière : ${PROFESSOR_SUBJECT_LABELS[cleanSubject]} (${cleanLevel}).
Question d'exercice : ${question.trim()}
Réponse de l'élève : ${answer.trim()}

Corrige cette réponse comme un professeur exigeant et bienveillant :
- Attribue une note sur 100.
- Indique clairement ce qui est juste et les éventuelles erreurs.
- Explique la solution modèle simplement.`;

      const response = await generateTextWithFallback(
        ai,
        {
          contents: evalPrompt,
          config: {
            systemInstruction:
              'Tu es YAMA, Professeur Intelligent. Corrige les exercices avec clarté et pédagogie.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                valide: { type: Type.BOOLEAN },
                score: { type: Type.NUMBER },
                correction_detaillee: { type: Type.STRING },
                explication_solution: { type: Type.STRING },
              },
              required: [
                'valide',
                'score',
                'correction_detaillee',
                'explication_solution',
              ],
            },
          },
        },
        20000
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        valide: boolean;
        score: number;
        correction_detaillee: string;
        explication_solution: string;
      };

      const cleanScore = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
      const state = loadMemory();
      const prof = normalizeProfessorState(state.professor);

      const attempt: ProfessorExerciseAttempt = {
        id: `exo-${Date.now()}`,
        subject: cleanSubject,
        level: cleanLevel,
        question: question.trim(),
        reponse_eleve: answer.trim(),
        valide: Boolean(parsed.valide),
        score: cleanScore,
        correction_detaillee: parsed.correction_detaillee,
        explication_solution: parsed.explication_solution,
        created_at: new Date().toISOString(),
      };

      prof.exercise_history.unshift(attempt);
      if (prof.exercise_history.length > 100) {
        prof.exercise_history = prof.exercise_history.slice(0, 100);
      }

      if (lessonId && attempt.valide) {
        const targetLesson = prof.lessons.find((l) => l.id === lessonId);
        if (targetLesson) {
          targetLesson.completed = true;
        }
      }

      state.professor = prof;
      saveMemory(state);

      res.json({ success: true, attempt, state });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/professor/exercise/evaluate');
    }
  });

  app.post('/api/professor/exam/generate', async (req, res) => {
    try {
      const subject = String(req.body?.subject || '').trim() as ProfessorSubject;
      const level = String(req.body?.level || '').trim() as ProfessorLevel;

      if (
        !VALID_PROFESSOR_SUBJECTS.includes(subject) ||
        !VALID_PROFESSOR_LEVELS.includes(level)
      ) {
        res.status(400).json({ error: 'Matière ou niveau invalide pour l’examen.' });
        return;
      }

      const ai = getAiClient();
      const subjectName = PROFESSOR_SUBJECT_LABELS[subject];
      const prompt = `Génère un examen d'évaluation de 4 questions (mélange de questions conceptuelles et cas pratiques) en "${subjectName}" pour le niveau "${level}".`;

      const response = await generateTextWithFallback(
        ai,
        {
          contents: prompt,
          config: {
            systemInstruction:
              'Tu es YAMA, Professeur Intelligent. Prépare des examens rigoureux et pédagogiques en français.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titre: { type: Type.STRING },
                questions: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      question: { type: Type.STRING },
                      reponse_attendue: { type: Type.STRING },
                    },
                    required: ['question', 'reponse_attendue'],
                  },
                },
              },
              required: ['titre', 'questions'],
            },
          },
        },
        20000
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        titre: string;
        questions: ProfessorExamQuestion[];
      };

      const questions: ProfessorExamQuestion[] = (
        Array.isArray(parsed.questions) ? parsed.questions : []
      )
        .slice(0, 4)
        .map((q) => ({
          question: String(q.question || ''),
          reponse_attendue: String(q.reponse_attendue || ''),
        }));

      res.json({
        success: true,
        exam: {
          subject,
          level,
          titre: parsed.titre || `Examen ${subjectName} (${level})`,
          questions,
        },
      });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/professor/exam/generate');
    }
  });

  app.post('/api/professor/exam/submit', async (req, res) => {
    try {
      const { subject, level, titre, questions, answers } = req.body as {
        subject?: ProfessorSubject;
        level?: ProfessorLevel;
        titre?: string;
        questions?: ProfessorExamQuestion[];
        answers?: string[];
      };

      if (
        !VALID_PROFESSOR_SUBJECTS.includes(subject as ProfessorSubject) ||
        !VALID_PROFESSOR_LEVELS.includes(level as ProfessorLevel) ||
        !Array.isArray(questions) ||
        questions.length === 0
      ) {
        res.status(400).json({ error: 'Données d’examen incomplètes.' });
        return;
      }

      const ai = getAiClient();
      const reponsesEleve = questions.map((_, idx) =>
        String(Array.isArray(answers) ? answers[idx] || '' : '').trim()
      );
      const formattedQA = questions
        .map(
          (q, idx) =>
            `Question ${idx + 1} : ${q.question}\nÉléments attendus : ${q.reponse_attendue}\nRéponse élève : ${reponsesEleve[idx] || 'Aucune réponse'}`
        )
        .join('\n\n');

      const response = await generateTextWithFallback(
        ai,
        {
          contents: `Corrige cet examen de ${PROFESSOR_SUBJECT_LABELS[subject!]} (${level}) :\n\n${formattedQA}`,
          config: {
            systemInstruction:
              'Tu es YAMA, Professeur Intelligent. Note l’examen sur 100, donne une mention (Ex: Très Bien, Bien, Passable, À renforcer) et un commentaire pédagogique.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                score: { type: Type.NUMBER },
                mention: { type: Type.STRING },
                commentaire_prof: { type: Type.STRING },
              },
              required: ['score', 'mention', 'commentaire_prof'],
            },
          },
        },
        25000
      );

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        score: number;
        mention: string;
        commentaire_prof: string;
      };

      const score = Math.max(0, Math.min(100, Math.round(Number(parsed.score) || 0)));
      const state = loadMemory();
      const prof = normalizeProfessorState(state.professor);

      const result: ProfessorExamResult = {
        id: `exam-res-${Date.now()}`,
        subject: subject!,
        level: level!,
        titre: (titre || `Examen ${PROFESSOR_SUBJECT_LABELS[subject!]}`).slice(0, 140),
        questions,
        reponses_eleve: reponsesEleve,
        score,
        mention:
          parsed.mention || (score >= 80 ? 'Très Bien' : score >= 60 ? 'Admis' : 'À renforcer'),
        commentaire_prof: parsed.commentaire_prof,
        created_at: new Date().toISOString(),
      };

      prof.exam_results.unshift(result);
      state.professor = prof;
      saveMemory(state);

      res.json({ success: true, result, state });
    } catch (error: unknown) {
      sendGeminiError(res, error, '/api/professor/exam/submit');
    }
  });

  app.post('/api/professor/library', (req, res) => {
    const { subject, level, titre, resume, points_cles } = req.body as {
      subject?: ProfessorSubject;
      level?: ProfessorLevel;
      titre?: string;
      resume?: string;
      points_cles?: string[];
    };

    if (!titre?.trim() || !resume?.trim()) {
      res.status(400).json({ error: 'Titre et résumé de fiche requis.' });
      return;
    }

    const state = loadMemory();
    const prof = normalizeProfessorState(state.professor);
    const item: ProfessorLibraryItem = {
      id: `lib-${Date.now()}`,
      subject: VALID_PROFESSOR_SUBJECTS.includes(subject as ProfessorSubject)
        ? (subject as ProfessorSubject)
        : prof.matiere_active,
      level: VALID_PROFESSOR_LEVELS.includes(level as ProfessorLevel)
        ? (level as ProfessorLevel)
        : prof.niveau_actif,
      titre: titre.trim().slice(0, 140),
      resume: resume.trim().slice(0, 4000),
      points_cles: Array.isArray(points_cles)
        ? points_cles.slice(0, 6)
        : ['Fiche de cours'],
      created_at: new Date().toISOString(),
    };
    prof.library.unshift(item);
    state.professor = prof;
    saveMemory(state);
    res.status(201).json({ success: true, item, state });
  });

  app.delete('/api/professor/library/:id', (req, res) => {
    const state = loadMemory();
    const prof = normalizeProfessorState(state.professor);
    prof.library = prof.library.filter((i) => i.id !== req.params.id);
    state.professor = prof;
    saveMemory(state);
    res.json({ success: true, state });
  });

  app.post('/api/professor/voice-session', (_req, res) => {
    const state = loadMemory();
    const prof = normalizeProfessorState(state.professor);
    prof.voice_sessions_count += 1;
    state.professor = prof;
    saveMemory(state);
    res.json({ success: true, voice_sessions_count: prof.voice_sessions_count, state });
  });

  // =============================================
  // YAMA MODE DIRECTEUR
  // SESSION & CENTRE CENTRAL D'AUTORISATION
  // =============================================
  app.get('/api/me', authenticateUser, (req, res) => {
    try {
      const user = getUser(req);
      if (!user) {
        res.status(401).json({
          success: false,
          message: 'Session utilisateur introuvable.',
        });
        return;
      }
      res.json({
        success: true,
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
        },
      });
    } catch (error) {
      console.error('YAMA SESSION:', error instanceof Error ? error.message : error);
      res.status(500).json({
        success: false,
        message: 'Impossible de vérifier la session.',
      });
    }
  });

  app.get('/api/director/me', (req, res) => {
    const user = getUser(req);
    res.json({
      success: true,
      user,
      director: {
        name: YAMA_DIRECTOR.name,
        status: YAMA_DIRECTOR.status,
        modules: YAMA_DIRECTOR.modules,
        protectedActions: YAMA_DIRECTOR.protectedActions,
        directorRole: YAMA_DIRECTOR.directorRole,
      },
    });
  });

  app.post('/api/director/session', (req, res) => {
    const requestedRole = req.body?.role;
    const role: DirectorUser['role'] =
      requestedRole === 'user'
        ? 'user'
        : requestedRole === 'admin'
        ? 'admin'
        : 'director';
    const directorEmail =
      (process.env.DIRECTOR_EMAIL || 'kougoumjunior12@gmail.com').trim().toLowerCase();
    const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    res.setHeader(
      'Set-Cookie',
      `yama_director_role=${encodeURIComponent(role)}; Path=/; HttpOnly; SameSite=Lax${isSecure ? '; Secure' : ''}`
    );
    const user: DirectorUser =
      role === 'director'
        ? { id: 1, name: 'Kougoum Junior (Roi)', email: directorEmail, role: 'director' }
        : role === 'admin'
        ? { id: 3, name: 'Administrateur Principal (YAMA)', email: 'admin@yama-universe.local', role: 'admin' }
        : { id: 2, name: 'Utilisateur Standard', email: 'utilisateur@yama.local', role: 'user' };
    res.json({ success: true, user });
  });

  // BOÎTE DE RÉCEPTION DES DÉCISIONS
  app.get('/api/director/requests', (req, res) => {
    try {
      const user = getUser(req);
      if (!YAMA_DIRECTOR.canDecide(user)) {
        res.status(403).json({
          success: false,
          message: 'Accès réservé au directeur.',
        });
        return;
      }

      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      const pendingRequests = dir.requests
        .filter((r) => r.status === 'pending')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      res.json({
        success: true,
        total: pendingRequests.length,
        requests: pendingRequests,
        allRequests: dir.requests,
        decisions: dir.decisions,
        shops: dir.shops,
        notifications: dir.notifications,
      });
    } catch (error) {
      console.error('YAMA DIRECTOR:', error);
      res.status(500).json({
        success: false,
        message: 'Impossible de charger les demandes.',
      });
    }
  });

  // Créer une demande de décision dans un module YAMA
  app.post('/api/director/requests', (req, res) => {
    try {
      const user = getUser(req);
      if (!YAMA_DIRECTOR.canDecide(user)) {
        res.status(403).json({
          success: false,
          message: 'Accès réservé au directeur.',
        });
        return;
      }

      const {
        module,
        target_id = 1,
        action,
        description,
        requestedBy,
        payload = {},
      } = req.body as {
        module?: YamaModule;
        target_id?: number;
        action?: string;
        description?: string;
        requestedBy?: string;
        payload?: Record<string, unknown>;
      };

      if (!module || !action?.trim() || !description?.trim()) {
        res.status(400).json({
          success: false,
          message: 'Module, action et description requis.',
        });
        return;
      }

      const newReq = createDirectorRequest({
        module,
        target_id: Number.isFinite(Number(target_id)) ? Number(target_id) : 1,
        action: action.trim(),
        description: description.trim(),
        requestedBy: requestedBy?.trim() || module,
        payload,
      });

      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      dir.requests.unshift(newReq);
      state.director = dir;
      saveMemory(state);

      res.status(201).json({
        success: true,
        request: newReq,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message: error instanceof Error ? error.message : 'Erreur création demande.',
      });
    }
  });

  // Approuver une demande de décision
  app.patch('/api/director/requests/:id/approve', (req, res) => {
    try {
      const user = getUser(req);
      if (!YAMA_DIRECTOR.canDecide(user)) {
        res.status(403).json({
          success: false,
          message: 'Seul le directeur peut prendre cette décision.',
        });
        return;
      }

      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      const target = dir.requests.find((r) => r.id === req.params.id);
      if (!target) {
        res.status(404).json({ success: false, message: 'Demande introuvable.' });
        return;
      }
      if (target.status !== 'pending') {
        res.status(409).json({ success: false, message: "Cette demande n'est plus disponible." });
        return;
      }

      approveDirectorRequest(target, user);
      const nextDecisionId =
        dir.decisions.reduce((max, d) => Math.max(max, d.id), 0) + 1;
      dir.decisions.unshift({
        id: nextDecisionId,
        director_id: user.id,
        module: target.module,
        target_id: target.target_id,
        action: `APPROVE_${target.action.toUpperCase()}`,
        description: target.description,
        created_at: new Date().toISOString(),
      });

      const nextNotifId =
        dir.notifications.reduce((max, n) => Math.max(max, n.id), 0) + 1;
      dir.notifications.unshift({
        id: nextNotifId,
        user_id: 101,
        title: `Autorisation accordée · ${target.module}`,
        message: `Le Directeur YAMA a approuvé l'action « ${target.action} » : ${target.description}`,
        is_read: false,
        created_at: new Date().toISOString(),
      });

      state.director = dir;
      saveMemory(state);

      res.json({
        success: true,
        message: 'Décision approuvée par le directeur.',
        request: target,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error instanceof Error ? error.message : 'Erreur lors de la validation.',
      });
    }
  });

  // Refuser une demande de décision
  app.patch('/api/director/requests/:id/reject', (req, res) => {
    try {
      const user = getUser(req);
      if (!YAMA_DIRECTOR.canDecide(user)) {
        res.status(403).json({
          success: false,
          message: 'Accès réservé au directeur.',
        });
        return;
      }

      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      const target = dir.requests.find((r) => r.id === req.params.id);
      if (!target) {
        res.status(404).json({ success: false, message: 'Demande introuvable.' });
        return;
      }
      if (target.status !== 'pending') {
        res.status(409).json({ success: false, message: 'Demande déjà traitée.' });
        return;
      }

      rejectDirectorRequest(target, user);
      const nextDecisionId =
        dir.decisions.reduce((max, d) => Math.max(max, d.id), 0) + 1;
      dir.decisions.unshift({
        id: nextDecisionId,
        director_id: user.id,
        module: target.module,
        target_id: target.target_id,
        action: `REJECT_${target.action.toUpperCase()}`,
        description: `Refusé : ${target.description}`,
        created_at: new Date().toISOString(),
      });

      const nextNotifId =
        dir.notifications.reduce((max, n) => Math.max(max, n.id), 0) + 1;
      dir.notifications.unshift({
        id: nextNotifId,
        user_id: 101,
        title: `Action refusée · ${target.module}`,
        message: `Le Directeur YAMA a refusé l'action « ${target.action} » : ${target.description}`,
        is_read: false,
        created_at: new Date().toISOString(),
      });

      state.director = dir;
      saveMemory(state);

      res.json({
        success: true,
        message: 'Demande refusée par le directeur.',
        request: target,
      });
    } catch (error) {
      res.status(500).json({
        success: false,
        message: error instanceof Error ? error.message : 'Erreur lors du refus.',
      });
    }
  });

  // =============================================
  // YAMA MODE DIRECTEUR — GESTION DES ADMINISTRATEURS
  // =============================================
  app.get('/api/director/admins', yamaRequireDirector, (_req, res) => {
    try {
      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      const admins = [...(dir.admins || [])].sort((a, b) => b.id - a.id);

      res.json({
        success: true,
        authority: 'director',
        total: admins.length,
        admins,
      });
    } catch (error) {
      console.error('YAMA ADMIN LIST:', error);
      res.status(500).json({
        success: false,
        message: 'Impossible de charger les administrateurs.',
      });
    }
  });

  app.post('/api/director/admins', yamaRequireDirector, (req, res) => {
    const director = (req as RequestWithDirector).director!;
    const name = String(req.body?.name || '').trim().slice(0, 80);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 120);
    if (!name || !email) {
      res.status(400).json({
        success: false,
        message: 'Nom et email administrateur requis.',
      });
      return;
    }

    const state = loadMemory();
    const dir = normalizeDirectorState(state.director);
    const admins = dir.admins || [];
    const nextId = admins.reduce((m, a) => Math.max(m, a.id), 9) + 1;
    const admin = {
      id: nextId,
      name,
      email,
      role: 'admin' as const,
      status: 'active' as const,
      created_at: new Date().toISOString(),
      suspended_at: null,
      suspended_by: null,
    };
    admins.unshift(admin);
    dir.admins = admins;
    state.director = dir;
    yamaDirectorLog(state, director.id, 'ADMIN_CREATED', 'user', admin.id, { email });
    saveMemory(state);

    res.status(201).json({
      success: true,
      authority: 'director',
      admin,
    });
  });

  app.patch('/api/director/admins/:id/suspend', yamaRequireDirector, (req, res) => {
    try {
      const director = (req as RequestWithDirector).director!;
      const id = Number(req.params.id);

      if (!Number.isSafeInteger(id) || id <= 0) {
        res.status(400).json({
          success: false,
          message: 'Identifiant invalide.',
        });
        return;
      }

      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      const admins = dir.admins || [];
      const admin = admins.find((a) => a.id === id);

      if (!admin || admin.role !== 'admin') {
        res.status(400).json({
          success: false,
          message: 'Administrateur introuvable.',
        });
        return;
      }

      if (
        director.role === 'director' &&
        (admin.id === 3 || admin.email.toLowerCase() === 'admin@yama-universe.local')
      ) {
        res.status(403).json({
          success: false,
          message: 'Aucun directeur ne peut suspendre ou rétrograder le Propriétaire Principal.',
        });
        return;
      }

      if (admin.status === 'suspended') {
        res.status(400).json({
          success: false,
          message: 'Compte déjà suspendu.',
        });
        return;
      }

      const previousStatus = admin.status;
      admin.status = 'suspended';
      admin.suspended_at = new Date().toISOString();
      admin.suspended_by = director.id;
      state.director = dir;

      yamaDirectorLog(state, director.id, 'ADMIN_SUSPENDED', 'user', id, {
        previousStatus,
      });

      const uni = normalizeUniverseState(state.universe);
      const events = uni.security_events || [];
      events.unshift({
        id: events.reduce((m, e) => Math.max(m, e.id), 0) + 1,
        user_id: director.id,
        event_type: 'ADMIN_SUSPENDED',
        description: `Administrateur #${id} (${admin.name}) suspendu par le Directeur.`,
        severity: 'warning',
        created_at: new Date().toISOString(),
      });
      uni.security_events = events.slice(0, 100);
      state.universe = uni;
      saveMemory(state);

      res.json({
        success: true,
        authority: 'director',
        message: 'Administrateur suspendu.',
        adminId: id,
      });
    } catch (error) {
      console.error('YAMA SUSPEND:', error);
      res.status(500).json({
        success: false,
        message: 'Erreur pendant la suspension.',
      });
    }
  });

  app.patch('/api/director/admins/:id/reactivate', yamaRequireDirector, (req, res) => {
    const director = (req as RequestWithDirector).director!;
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id <= 0) {
      res.status(400).json({ success: false, message: 'Identifiant invalide.' });
      return;
    }

    const state = loadMemory();
    const dir = normalizeDirectorState(state.director);
    const admin = (dir.admins || []).find((a) => a.id === id);
    if (!admin || admin.role !== 'admin') {
      res.status(404).json({ success: false, message: 'Administrateur introuvable.' });
      return;
    }
    if (admin.status === 'active') {
      res.status(400).json({ success: false, message: 'Compte déjà actif.' });
      return;
    }

    const previousStatus = admin.status;
    admin.status = 'active';
    admin.suspended_at = null;
    admin.suspended_by = null;
    state.director = dir;
    yamaDirectorLog(state, director.id, 'ADMIN_REACTIVATED', 'user', id, {
      previousStatus,
    });
    saveMemory(state);

    res.json({
      success: true,
      authority: 'director',
      message: 'Administrateur réactivé.',
      adminId: id,
    });
  });

  // Lister ou créer des boutiques YAMA SHOP
  app.get('/api/director/shops', (req, res) => {
    const user = getUser(req);
    if (!YAMA_DIRECTOR.canDecide(user)) {
      res.status(403).json({
        success: false,
        message: 'Accès réservé au directeur YAMA.',
      });
      return;
    }
    const state = loadMemory();
    const dir = normalizeDirectorState(state.director);
    res.json({ success: true, shops: dir.shops });
  });

  app.post('/api/director/shops', (req, res) => {
    const user = getUser(req);
    if (!YAMA_DIRECTOR.canDecide(user)) {
      res.status(403).json({
        success: false,
        message: 'Accès réservé au directeur YAMA.',
      });
      return;
    }
    const { name, owner_name, category } = req.body as {
      name?: string;
      owner_name?: string;
      category?: string;
    };
    if (!name?.trim()) {
      res.status(400).json({ success: false, message: 'Nom de boutique requis.' });
      return;
    }
    const state = loadMemory();
    const dir = normalizeDirectorState(state.director);
    const nextId = dir.shops.reduce((max, s) => Math.max(max, s.id), 0) + 1;
    const shop = {
      id: nextId,
      name: name.trim(),
      owner_id: 100 + nextId,
      owner_name: owner_name?.trim() || 'Vendeur Yama Shop',
      category: category?.trim() || 'Commerce Général',
      status: 'pending' as const,
      created_at: new Date().toISOString(),
    };
    dir.shops.push(shop);
    state.director = dir;
    saveMemory(state);
    res.status(201).json({ success: true, shop });
  });

  // APPROBATION OFFICIELLE DES BOUTIQUES
  app.patch('/api/director/shops/:id/approve', (req, res) => {
    try {
      const user = getUser(req);

      // 1. Vérification du Propriétaire ou du Directeur
      if (!user || (user.role !== 'director' && user.role !== 'admin')) {
        res.status(403).json({
          success: false,
          message: 'Accès réservé au Propriétaire ou au Directeur YAMA.',
        });
        return;
      }

      // 2. Vérification de l'identifiant
      const shopId = Number(req.params.id);
      if (!Number.isSafeInteger(shopId) || shopId <= 0) {
        res.status(400).json({
          success: false,
          message: 'Identifiant de boutique invalide.',
        });
        return;
      }

      // 3. Vérification de la boutique
      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      const shop = dir.shops.find((s) => s.id === shopId);

      if (!shop) {
        res.status(404).json({
          success: false,
          message: 'Boutique introuvable.',
        });
        return;
      }

      if (shop.status !== 'pending') {
        res.status(409).json({
          success: false,
          message: 'Cette boutique a déjà été traitée.',
        });
        return;
      }

      // 4. Transaction atomique sur l'état persisté
      shop.status = 'active';

      // 5. Enregistrement de la décision
      const nextDecisionId =
        dir.decisions.reduce((max, d) => Math.max(max, d.id), 0) + 1;
      dir.decisions.unshift({
        id: nextDecisionId,
        director_id: user.id,
        module: 'YAMA_SHOP',
        target_id: shopId,
        action: 'APPROVE_SHOP',
        description: `Boutique approuvée par le directeur (${shop.name}).`,
        created_at: new Date().toISOString(),
      });

      // 6. Notification du vendeur
      const nextNotifId =
        dir.notifications.reduce((max, n) => Math.max(max, n.id), 0) + 1;
      dir.notifications.unshift({
        id: nextNotifId,
        user_id: shop.owner_id,
        title: 'Boutique approuvée',
        message: 'Félicitations ! Votre boutique YAMA SHOP est activée.',
        is_read: false,
        created_at: new Date().toISOString(),
      });

      state.director = dir;
      saveMemory(state);

      // 7. Confirmation
      res.json({
        success: true,
        message: 'Boutique approuvée avec succès.',
        shopId,
        status: 'active',
        decisionBy: user.id,
      });
    } catch (error) {
      console.error('YAMA DIRECTOR APPROVAL:', error);
      res.status(500).json({
        success: false,
        message: "Erreur pendant l'approbation.",
      });
    }
  });

  app.patch('/api/director/shops/:id/reject', (req, res) => {
    try {
      const user = getUser(req);
      if (!user || (user.role !== 'director' && user.role !== 'admin')) {
        res.status(403).json({
          success: false,
          message: 'Accès réservé au Propriétaire ou au Directeur YAMA.',
        });
        return;
      }
      const shopId = Number(req.params.id);
      if (!Number.isSafeInteger(shopId) || shopId <= 0) {
        res.status(400).json({
          success: false,
          message: 'Identifiant de boutique invalide.',
        });
        return;
      }
      const state = loadMemory();
      const dir = normalizeDirectorState(state.director);
      const shop = dir.shops.find((s) => s.id === shopId);
      if (!shop) {
        res.status(404).json({ success: false, message: 'Boutique introuvable.' });
        return;
      }
      if (shop.status !== 'pending') {
        res.status(409).json({ success: false, message: 'Cette boutique a déjà été traitée.' });
        return;
      }

      shop.status = 'rejected';
      const nextDecisionId =
        dir.decisions.reduce((max, d) => Math.max(max, d.id), 0) + 1;
      dir.decisions.unshift({
        id: nextDecisionId,
        director_id: user.id,
        module: 'YAMA_SHOP',
        target_id: shopId,
        action: 'REJECT_SHOP',
        description: `Boutique refusée par le directeur (${shop.name}).`,
        created_at: new Date().toISOString(),
      });

      const nextNotifId =
        dir.notifications.reduce((max, n) => Math.max(max, n.id), 0) + 1;
      dir.notifications.unshift({
        id: nextNotifId,
        user_id: shop.owner_id,
        title: 'Boutique refusée',
        message: 'Votre demande de boutique YAMA SHOP nécessite une mise en conformité.',
        is_read: false,
        created_at: new Date().toISOString(),
      });

      state.director = dir;
      saveMemory(state);

      res.json({
        success: true,
        message: 'Boutique refusée.',
        shopId,
        status: 'rejected',
        decisionBy: user.id,
      });
    } catch (error) {
      console.error('YAMA DIRECTOR REJECT SHOP:', error);
      res.status(500).json({ success: false, message: 'Erreur pendant le refus.' });
    }
  });

  app.patch('/api/director/notifications/:id/read', (req, res) => {
    const user = getUser(req);
    if (!YAMA_DIRECTOR.canDecide(user)) {
      res.status(403).json({ success: false, message: 'Accès réservé au directeur.' });
      return;
    }
    const notifId = Number(req.params.id);
    const state = loadMemory();
    const dir = normalizeDirectorState(state.director);
    const notif = dir.notifications.find((n) => n.id === notifId);
    if (notif) {
      notif.is_read = true;
      state.director = dir;
      saveMemory(state);
    }
    res.json({ success: true });
  });

  // =============================================
  // YAMA SUPER SÉCURITÉ
  // ANALYSE ANTI-PHISHING & REGISTRE D'INCIDENTS
  // =============================================
  app.post('/api/security/analyze-url', (req, res) => {
    try {
      const user = getUser(req);
      if (!user) {
        res.status(401).json({
          success: false,
          message: 'Connexion nécessaire.',
        });
        return;
      }

      const input = String(req.body?.url || '').trim();
      if (!input || input.length > 2048) {
        res.status(400).json({
          success: false,
          message: 'Lien invalide.',
        });
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(input);
      } catch {
        res.status(400).json({
          success: false,
          message: 'Format de lien incorrect.',
        });
        return;
      }

      if (!['http:', 'https:'].includes(parsed.protocol)) {
        res.status(400).json({
          success: false,
          message: 'Protocole non autorisé.',
        });
        return;
      }

      const hostname = parsed.hostname.toLowerCase();
      const warnings: string[] = [];

      if (parsed.protocol !== 'https:') {
        warnings.push('Connexion sans HTTPS.');
      }
      if (parsed.username || parsed.password) {
        warnings.push('Identifiants intégrés dans le lien.');
      }
      if (hostname.startsWith('xn--') || hostname.includes('.xn--')) {
        warnings.push('Nom de domaine internationalisé suspect.');
      }
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) {
        warnings.push('Adresse IP utilisée comme domaine.');
      }
      if (hostname.split('.').length > 5) {
        warnings.push('Sous-domaines particulièrement nombreux.');
      }

      const suspiciousWords = [
        'verify',
        'secure-login',
        'password',
        'account-update',
        'wallet',
        'signin',
        'urgent',
        'verification',
      ];
      const urlText = hostname + parsed.pathname.toLowerCase();
      if (suspiciousWords.some((word) => urlText.includes(word))) {
        warnings.push('Mots fréquemment utilisés dans les liens de phishing.');
      }

      const severity: SecuritySeverity =
        warnings.length >= 3 ? 'high' : warnings.length >= 1 ? 'medium' : 'low';

      const title =
        severity === 'high'
          ? 'Lien potentiellement dangereux'
          : severity === 'medium'
          ? 'Lien à vérifier'
          : 'Aucun indicateur évident détecté';

      const description = warnings.length
        ? warnings.join(' ')
        : 'Aucun indicateur suspect détecté par les contrôles locaux.';

      // Ne jamais enregistrer les paramètres privés éventuellement présents dans l'URL.
      const safeTarget = parsed.origin + parsed.pathname;

      const state = loadMemory();
      const sec = normalizeSecurityState(state.security);
      const alertId = sec.alerts.reduce((m, a) => Math.max(m, a.id), 0) + 1;
      sec.alerts.unshift({
        id: alertId,
        user_id: user.id,
        category: 'SUSPICIOUS_LINK',
        severity,
        title,
        description,
        target: safeTarget,
        status: 'pending',
        reviewed_by: null,
        reviewed_at: null,
        created_at: new Date().toISOString(),
      });
      state.security = sec;
      saveMemory(state);

      res.json({
        success: true,
        alertId,
        module: YAMA_SECURITY.name,
        severity,
        title,
        warnings,
        target: safeTarget,
        recommendation:
          severity === 'low'
            ? 'Reste vigilant et vérifie le domaine.'
            : "Ne saisis aucun mot de passe et n'ouvre pas le lien avant vérification.",
        note: 'Analyse heuristique locale, pas une certification de sécurité.',
      });
    } catch (error) {
      console.error('YAMA SECURITY:', error);
      res.status(500).json({
        success: false,
        message: "Erreur pendant l'analyse.",
      });
    }
  });

  app.post('/api/security/report', (req, res) => {
    try {
      const user = getUser(req);
      if (!user) {
        res.status(401).json({
          success: false,
          message: 'Connexion nécessaire.',
        });
        return;
      }

      const { category, title, description, severity } = req.body as {
        category?: SecurityAlertCategory;
        title?: string;
        description?: string;
        severity?: SecuritySeverity;
      };

      if (
        !category ||
        !YAMA_SECURITY.categories.includes(category as (typeof YAMA_SECURITY.categories)[number]) ||
        !severity ||
        !YAMA_SECURITY.severities.includes(severity) ||
        typeof title !== 'string' ||
        typeof description !== 'string' ||
        !title.trim() ||
        !description.trim() ||
        title.length > 150 ||
        description.length > 2000
      ) {
        res.status(400).json({
          success: false,
          message: "Informations d'incident invalides.",
        });
        return;
      }

      const state = loadMemory();
      const alertId = yamaSendDirectorAlert(state, {
        userId: user.id,
        category,
        severity,
        title: title.trim(),
        description: description.trim(),
      });
      saveMemory(state);

      res.status(201).json({
        success: true,
        alertId,
        message: 'Incident enregistré dans YAMA.',
      });
    } catch (error) {
      console.error('YAMA INCIDENT:', error);
      res.status(500).json({
        success: false,
        message: "Impossible d'enregistrer l'incident.",
      });
    }
  });

  // =============================================
  // YAMA ANTI-INTRUSION — ROUTE LOGIN PROTÉGÉE
  // =============================================
  app.post('/api/login', (req, res) => {
    try {
      const identifier = String(req.body?.email || req.body?.identifier || '').trim();
      const password = String(req.body?.password || '');

      if (!identifier || !password) {
        res.status(400).json({
          success: false,
          message: 'Identifiant et mot de passe requis.',
        });
        return;
      }

      const state = loadMemory();
      const lockStatus = yamaCheckLoginLock(state, identifier);
      if (lockStatus.blocked) {
        res.status(423).json({
          success: false,
          locked: true,
          remainingSeconds: lockStatus.remainingSeconds,
          message: 'Compte temporairement bloqué par YAMA ANTI-INTRUSION.',
        });
        return;
      }

      const expectedPasscode = process.env.YAMA_DIRECTOR_PASSCODE;
      const isValidPasscode = Boolean(
        expectedPasscode &&
          password.length === expectedPasscode.length &&
          crypto.timingSafeEqual(
            Buffer.from(password, 'utf8'),
            Buffer.from(expectedPasscode, 'utf8')
          )
      );

      if (!isValidPasscode) {
        const result = yamaRecordLoginFailure(state, identifier, req, 1);
        if (result.blocked) {
          res.status(423).json({
            success: false,
            locked: true,
            attempts: result.attempts,
            alertId: result.alertId,
            message:
              'Trop de tentatives échouées. Compte temporairement bloqué par YAMA ANTI-INTRUSION (15 min).',
          });
          return;
        }
        res.status(401).json({
          success: false,
          locked: false,
          attempts: result.attempts,
          remainingAttempts: Math.max(0, YAMA_SECURITY.MAX_ATTEMPTS - result.attempts),
          message: `Identifiants incorrects (${result.attempts}/${YAMA_SECURITY.MAX_ATTEMPTS} tentatives).`,
        });
        return;
      }

      yamaRecordLoginSuccess(state, identifier, req, 1);
      res.json({
        success: true,
        message: 'Connexion vérifiée et autorisée par YAMA ANTI-INTRUSION.',
      });
    } catch (error) {
      console.error('YAMA LOGIN:', error);
      res.status(500).json({
        success: false,
        message: 'Erreur lors de la vérification de connexion.',
      });
    }
  });

  // =============================================
  // TABLEAU DE SURVEILLANCE & DÉCISION DIRECTEUR
  // =============================================
  app.get('/api/director/security/alerts', yamaRequireDirector, (req, res) => {
    try {
      const director = (req as RequestWithDirector).director!;
      const state = loadMemory();
      const sec = normalizeSecurityState(state.security);
      const severityWeight: Record<SecuritySeverity, number> = {
        critical: 1,
        high: 2,
        medium: 3,
        low: 4,
      };
      const sorted = [...sec.alerts]
        .sort((a, b) => {
          const diff = severityWeight[a.severity] - severityWeight[b.severity];
          if (diff !== 0) return diff;
          return b.created_at.localeCompare(a.created_at);
        })
        .slice(0, 200);

      const activeLocks = sec.account_locks.filter(
        (l) => l.locked_until && new Date(l.locked_until) > new Date()
      );

      res.json({
        success: true,
        module: YAMA_SECURITY.name,
        authority: 'director',
        director: director.id,
        total: sorted.length,
        alerts: sorted,
        activeLocks,
        recentEventsCount: sec.login_events.length,
      });
    } catch (error) {
      console.error('YAMA SECURITY DASHBOARD:', error);
      res.status(500).json({
        success: false,
        message: 'Impossible de charger les alertes.',
      });
    }
  });

  app.patch('/api/director/security/alerts/:id', yamaRequireDirector, (req, res) => {
    try {
      const director = (req as RequestWithDirector).director!;
      const id = Number(req.params.id);
      if (!Number.isSafeInteger(id) || id <= 0) {
        res.status(400).json({
          success: false,
          message: "Identifiant d'alerte invalide.",
        });
        return;
      }

      const status = req.body?.status as SecurityAlertStatus;
      const allowedStatuses: SecurityAlertStatus[] = [
        'investigating',
        'reviewed',
        'resolved',
        'false_positive',
      ];
      if (!allowedStatuses.includes(status)) {
        res.status(400).json({
          success: false,
          message: 'Statut non autorisé.',
        });
        return;
      }

      const state = loadMemory();
      const sec = normalizeSecurityState(state.security);
      const alert = sec.alerts.find((a) => a.id === id);

      if (!alert) {
        res.status(404).json({
          success: false,
          message: 'Alerte introuvable.',
        });
        return;
      }
      if (alert.status === 'resolved' || alert.status === 'false_positive') {
        res.status(409).json({
          success: false,
          message: 'Alerte déjà clôturée.',
        });
        return;
      }

      alert.status = status;
      alert.reviewed_by = director.id;
      alert.reviewed_at = new Date().toISOString();

      const dir = normalizeDirectorState(state.director);
      const nextDecisionId = dir.decisions.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      dir.decisions.unshift({
        id: nextDecisionId,
        director_id: director.id,
        module: 'YAMA_SUPER_SECURITY',
        target_id: id,
        action: `ALERT_${status.toUpperCase()}`,
        description: `Alerte #${id} (${alert.title}) marquée « ${status} ».`,
        created_at: new Date().toISOString(),
      });

      state.security = sec;
      state.director = dir;
      saveMemory(state);

      res.json({
        success: true,
        message: 'Décision du directeur enregistrée.',
        alertId: id,
        status,
      });
    } catch (error) {
      console.error('YAMA SECURITY REVIEW:', error);
      res.status(500).json({
        success: false,
        message: 'Erreur de traitement.',
      });
    }
  });

  app.post('/api/director/security/unlock', yamaRequireDirector, (req, res) => {
    const director = (req as RequestWithDirector).director!;
    const identifierHash = String(req.body?.identifier_hash || '').trim();
    const state = loadMemory();
    const sec = normalizeSecurityState(state.security);
    const before = sec.account_locks.length;
    sec.account_locks = identifierHash
      ? sec.account_locks.filter((l) => l.identifier_hash !== identifierHash)
      : [];
    const removed = before - sec.account_locks.length;

    if (removed > 0) {
      const dir = normalizeDirectorState(state.director);
      const nextDecisionId = dir.decisions.reduce((m, d) => Math.max(m, d.id), 0) + 1;
      dir.decisions.unshift({
        id: nextDecisionId,
        director_id: director.id,
        module: 'YAMA_SUPER_SECURITY',
        target_id: 0,
        action: 'UNLOCK_ACCOUNT',
        description: `${removed} blocage(s) anti-intrusion levé(s) par le directeur.`,
        created_at: new Date().toISOString(),
      });
      state.director = dir;
    }

    state.security = sec;
    saveMemory(state);
    res.json({ success: true, unlocked: removed });
  });

  // =============================================
  // YAMA IA — RAPPORT DE SÉCURITÉ DU DIRECTEUR
  // =============================================
  app.get('/api/director/security/briefing', yamaRequireDirector, (_req, res) => {
    try {
      const state = loadMemory();
      const sec = normalizeSecurityState(state.security);
      const severityWeight: Record<SecuritySeverity, number> = {
        critical: 1,
        high: 2,
        medium: 3,
        low: 4,
      };
      const pending = sec.alerts
        .filter((a) => a.status === 'pending' || a.status === 'investigating')
        .sort((a, b) => {
          const diff = severityWeight[a.severity] - severityWeight[b.severity];
          if (diff !== 0) return diff;
          return b.created_at.localeCompare(a.created_at);
        })
        .slice(0, 50);

      const summary = {
        critical: pending.filter((a) => a.severity === 'critical').length,
        high: pending.filter((a) => a.severity === 'high').length,
        medium: pending.filter((a) => a.severity === 'medium').length,
        low: pending.filter((a) => a.severity === 'low').length,
        total: pending.length,
      };

      const incidentsText =
        pending.length > 0
          ? pending
              .map(
                (alert, index) =>
                  `${index + 1}. ${alert.title}\n   Module : ${alert.category}\n   Gravité : ${alert.severity}\n   Description : ${alert.description}\n   Statut : ${alert.status}`
              )
              .join('\n\n')
          : 'Aucun incident en attente de validation.';

      const briefing = `YAMA IA - RAPPORT DE SÉCURITÉ

Alertes en attente : ${summary.total}
Alertes critiques : ${summary.critical}
Alertes élevées : ${summary.high}
Alertes moyennes : ${summary.medium}

INCIDENTS À EXAMINER :

${incidentsText}

MISSION DE YAMA IA :

1. Résumer les menaces.
2. Identifier les incidents prioritaires.
3. Expliquer les risques.
4. Proposer des mesures défensives.
5. Présenter les décisions nécessitant l'approbation du directeur.

Ne jamais prétendre qu'une action a été exécutée sans confirmation réelle du système.`;

      res.json({
        success: true,
        module: 'YAMA_IA',
        summary,
        urgent: summary.critical + summary.high,
        briefing,
        alerts: pending,
      });
    } catch (error) {
      console.error('YAMA AI SECURITY:', error);
      res.status(500).json({
        success: false,
        message: 'Erreur de génération du rapport.',
      });
    }
  });

  // =============================================
  // YAMA-UNIVERSE (YAMA-ROBOTICS <-> YAMA-SHOP)
  // =============================================
  app.get('/api/universe/status', (_req, res) => {
    const state = loadMemory();
    const dir = normalizeDirectorState(state.director);
    const sec = normalizeSecurityState(state.security);
    const uni = normalizeUniverseState(state.universe);

    res.json({
      success: true,
      universe: {
        appName: process.env.APP_NAME || 'YAMA_ROBOTICS',
        directorRole: process.env.DIRECTOR_ROLE || 'director',
        shopApiUrl: process.env.YAMA_SHOP_API_URL || 'http://localhost:3000/api',
        sharedSecretConfigured: Boolean(process.env.YAMA_SHOP_API_SECRET),
        jwtSecretConfigured: Boolean(process.env.JWT_SECRET),
        geminiConfigured: Boolean(process.env.GEMINI_API_KEY),
        shops: {
          total: dir.shops.length,
          active: dir.shops.filter((s) => s.status === 'active').length,
          pending: dir.shops.filter((s) => s.status === 'pending').length,
        },
        pendingDirectorRequests: dir.requests.filter((r) => r.status === 'pending').length,
        pendingSecurityAlerts: sec.alerts.filter(
          (a) => a.status === 'pending' || a.status === 'investigating'
        ).length,
        roboticsLogs: uni.robotics_logs.slice(0, 20),
        lastSyncAt: uni.last_sync_at,
        syncCount: uni.sync_count,
        connectedDevices: uni.connected_devices || [],
        memories: uni.memories || [],
        securityEvents: (uni.security_events || []).slice(0, 30),
        integrations: uni.integrations || [],
      },
    });
  });

  // Appareils connectés (`connected_devices`)
  app.post('/api/universe/devices', (req, res) => {
    const {
      device_name,
      device_type = 'other',
      device_identifier = '',
    } = req.body as {
      device_name?: string;
      device_type?: DeviceType;
      device_identifier?: string;
    };
    const allowedTypes: DeviceType[] = ['phone', 'computer', 'car', 'tablet', 'other'];
    if (!device_name?.trim() || !allowedTypes.includes(device_type)) {
      res.status(400).json({
        success: false,
        message: 'Nom et type d’appareil valides requis.',
      });
      return;
    }

    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const devices = uni.connected_devices || [];
    const nextId = devices.reduce((m, d) => Math.max(m, d.id), 0) + 1;
    const now = new Date().toISOString();

    const newDevice = {
      id: nextId,
      user_id: 1,
      device_name: device_name.trim().slice(0, 80),
      device_type,
      device_identifier: device_identifier.trim().slice(0, 80) || `dev-${nextId}`,
      permission_status: 'pending' as DevicePermissionStatus,
      last_seen: now,
      created_at: now,
    };
    devices.unshift(newDevice);
    uni.connected_devices = devices;

    const events = uni.security_events || [];
    events.unshift({
      id: events.reduce((m, e) => Math.max(m, e.id), 0) + 1,
      user_id: 1,
      event_type: 'DEVICE_REGISTERED',
      description: `Appareil « ${newDevice.device_name} » (${newDevice.device_type}) inscrit en attente d'autorisation.`,
      severity: 'info',
      created_at: now,
    });
    uni.security_events = events.slice(0, 100);

    state.universe = uni;
    saveMemory(state);
    res.status(201).json({ success: true, device: newDevice });
  });

  app.patch('/api/universe/devices/:id/status', yamaRequireDirector, (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.permission_status as DevicePermissionStatus;
    const allowed: DevicePermissionStatus[] = ['pending', 'authorized', 'revoked'];
    if (!Number.isSafeInteger(id) || id <= 0 || !allowed.includes(status)) {
      res.status(400).json({ success: false, message: 'Paramètres invalides.' });
      return;
    }

    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const devices = uni.connected_devices || [];
    const target = devices.find((d) => d.id === id);
    if (!target) {
      res.status(404).json({ success: false, message: 'Appareil introuvable.' });
      return;
    }

    const now = new Date().toISOString();
    target.permission_status = status;
    target.last_seen = now;

    const events = uni.security_events || [];
    events.unshift({
      id: events.reduce((m, e) => Math.max(m, e.id), 0) + 1,
      user_id: 1,
      event_type: `DEVICE_${status.toUpperCase()}`,
      description: `Permission de l'appareil « ${target.device_name} » passée à « ${status} » par le Directeur.`,
      severity: status === 'revoked' ? 'warning' : 'info',
      created_at: now,
    });
    uni.security_events = events.slice(0, 100);

    state.universe = uni;
    saveMemory(state);
    res.json({ success: true, device: target });
  });

  // Mémoires validées de YAMA (`memories`)
  app.post('/api/universe/memories', (req, res) => {
    const { memory_key, memory_value } = req.body as {
      memory_key?: string;
      memory_value?: string;
    };
    if (!memory_key?.trim() || !memory_value?.trim()) {
      res.status(400).json({ success: false, message: 'Clé et valeur de mémoire requises.' });
      return;
    }

    const cleanKey = memory_key.trim().slice(0, 64);
    const cleanVal = memory_value.trim().slice(0, 500);
    const user = getUser(req);
    const autoApprove: 0 | 1 =
      user && (user.role === 'director' || user.role === 'admin') ? 1 : 0;

    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const memories = uni.memories || [];
    const now = new Date().toISOString();

    const existing = memories.find((m) => m.memory_key === cleanKey);
    if (existing) {
      existing.memory_value = cleanVal;
      existing.approved = autoApprove;
      existing.updated_at = now;
      state.universe = uni;
      saveMemory(state);
      res.json({ success: true, memory: existing });
      return;
    }

    const newMem = {
      id: memories.reduce((m, x) => Math.max(m, x.id), 0) + 1,
      user_id: 1,
      memory_key: cleanKey,
      memory_value: cleanVal,
      approved: autoApprove,
      created_at: now,
      updated_at: now,
    };
    memories.unshift(newMem);
    uni.memories = memories;
    state.universe = uni;
    saveMemory(state);
    res.status(201).json({ success: true, memory: newMem });
  });

  app.patch('/api/universe/memories/:id/approve', yamaRequireDirector, (req, res) => {
    const id = Number(req.params.id);
    const approved: 0 | 1 = req.body?.approved === 0 ? 0 : 1;
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const target = (uni.memories || []).find((m) => m.id === id);
    if (!target) {
      res.status(404).json({ success: false, message: 'Mémoire introuvable.' });
      return;
    }
    target.approved = approved;
    target.updated_at = new Date().toISOString();
    state.universe = uni;
    saveMemory(state);
    res.json({ success: true, memory: target });
  });

  app.delete('/api/universe/memories/:id', yamaRequireDirector, (req, res) => {
    const id = Number(req.params.id);
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    uni.memories = (uni.memories || []).filter((m) => m.id !== id);
    state.universe = uni;
    saveMemory(state);
    res.json({ success: true });
  });

  // Intégrations (`integrations`)
  app.patch('/api/universe/integrations/:id', yamaRequireDirector, (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status as 'pending' | 'connected' | 'revoked';
    if (!['pending', 'connected', 'revoked'].includes(status)) {
      res.status(400).json({ success: false, message: 'Statut intégration invalide.' });
      return;
    }
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const target = (uni.integrations || []).find((i) => i.id === id);
    if (!target) {
      res.status(404).json({ success: false, message: 'Intégration introuvable.' });
      return;
    }
    target.status = status;
    const events = uni.security_events || [];
    events.unshift({
      id: events.reduce((m, e) => Math.max(m, e.id), 0) + 1,
      user_id: 1,
      event_type: 'INTEGRATION_STATUS',
      description: `Intégration « ${target.provider} » passée au statut « ${status} ».`,
      severity: status === 'revoked' ? 'warning' : 'info',
      created_at: new Date().toISOString(),
    });
    uni.security_events = events.slice(0, 100);
    state.universe = uni;
    saveMemory(state);
    res.json({ success: true, integration: target });
  });

  // Compatibilité directe YAMA-ROBOTICS (/api/memories, /api/devices, /api/director/security)
  app.get('/api/memories', (_req, res) => {
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    res.json({ success: true, memories: uni.memories || [] });
  });

  app.post('/api/memories', (req, res) => {
    const key = String(req.body?.key ?? req.body?.memory_key ?? '').trim().slice(0, 100);
    const value = String(req.body?.value ?? req.body?.memory_value ?? '').trim().slice(0, 1000);
    if (!key || !value) {
      res.status(400).json({ success: false, message: 'Mémoire invalide.' });
      return;
    }
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const memories = uni.memories || [];
    const now = new Date().toISOString();
    const existing = memories.find((m) => m.memory_key === key);
    if (existing) {
      existing.memory_value = value;
      existing.approved = 0;
      existing.updated_at = now;
      state.universe = uni;
      saveMemory(state);
      res.status(200).json({
        success: true,
        memory: existing,
        message: "Mémoire enregistrée en attente d'approbation.",
      });
      return;
    }
    const newMem = {
      id: memories.reduce((m, x) => Math.max(m, x.id), 0) + 1,
      user_id: 1,
      memory_key: key,
      memory_value: value,
      approved: 0 as const,
      created_at: now,
      updated_at: now,
    };
    memories.unshift(newMem);
    uni.memories = memories;
    state.universe = uni;
    saveMemory(state);
    res.status(201).json({
      success: true,
      memory: newMem,
      message: "Mémoire enregistrée en attente d'approbation.",
    });
  });

  app.post('/api/memories/:id/approve', yamaRequireDirector, (req, res) => {
    const id = Number(req.params.id);
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const target = (uni.memories || []).find((m) => m.id === id);
    if (!target) {
      res.status(404).json({ success: false, message: 'Mémoire introuvable.' });
      return;
    }
    target.approved = 1;
    target.updated_at = new Date().toISOString();
    state.universe = uni;
    saveMemory(state);
    res.json({ success: true, message: 'Mémoire approuvée.', memory: target });
  });

  app.delete('/api/memories/:id', yamaRequireDirector, (req, res) => {
    const id = Number(req.params.id);
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const before = (uni.memories || []).length;
    uni.memories = (uni.memories || []).filter((m) => m.id !== id);
    state.universe = uni;
    saveMemory(state);
    res.json({
      success: uni.memories.length < before,
      message: 'Suppression de la mémoire terminée.',
    });
  });

  app.get('/api/devices', (_req, res) => {
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    res.json({ success: true, devices: uni.connected_devices || [] });
  });

  app.post('/api/devices', (req, res) => {
    const name = String(req.body?.name ?? req.body?.device_name ?? '').trim().slice(0, 100);
    const type = String(req.body?.type ?? req.body?.device_type ?? 'other') as DeviceType;
    const identifier = String(req.body?.identifier ?? req.body?.device_identifier ?? '').trim().slice(0, 200);
    const allowedTypes: DeviceType[] = ['phone', 'computer', 'car', 'tablet', 'other'];
    if (!name || !allowedTypes.includes(type)) {
      res.status(400).json({ success: false, message: 'Informations appareil invalides.' });
      return;
    }
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const devices = uni.connected_devices || [];
    const nextId = devices.reduce((m, d) => Math.max(m, d.id), 0) + 1;
    const now = new Date().toISOString();
    const newDevice = {
      id: nextId,
      user_id: 1,
      device_name: name,
      device_type: type,
      device_identifier: identifier || `dev-${nextId}`,
      permission_status: 'pending' as DevicePermissionStatus,
      last_seen: now,
      created_at: now,
    };
    devices.unshift(newDevice);
    uni.connected_devices = devices;
    state.universe = uni;
    saveMemory(state);
    res.status(201).json({
      success: true,
      deviceId: nextId,
      permission: 'pending',
      device: newDevice,
      message: "Appareil enregistré en attente d'autorisation.",
    });
  });

  app.post('/api/director/devices/:id/authorize', yamaRequireDirector, (req, res) => {
    const deviceId = Number(req.params.id);
    if (!Number.isSafeInteger(deviceId) || deviceId <= 0) {
      res.status(400).json({ success: false, message: 'Identifiant invalide.' });
      return;
    }
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const target = (uni.connected_devices || []).find((d) => d.id === deviceId);
    if (!target) {
      res.status(404).json({ success: false, message: 'Appareil introuvable.' });
      return;
    }
    const now = new Date().toISOString();
    target.permission_status = 'authorized';
    target.last_seen = now;
    const events = uni.security_events || [];
    events.unshift({
      id: events.reduce((m, e) => Math.max(m, e.id), 0) + 1,
      user_id: 1,
      event_type: 'DEVICE_AUTHORIZATION',
      description: `Autorisation appareil ${deviceId} (${target.device_name})`,
      severity: 'warning',
      created_at: now,
    });
    uni.security_events = events.slice(0, 100);
    state.universe = uni;
    saveMemory(state);
    res.json({ success: true, message: 'Appareil autorisé.', device: target });
  });

  app.get('/api/director/security', yamaRequireDirector, (_req, res) => {
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    res.json({ success: true, events: (uni.security_events || []).slice(0, 100) });
  });

  app.post('/api/robotics/command', (req, res) => {
    const {
      command,
      targetDevice = 'YAMA-AUTO-01',
      requireDirectorApproval = false,
    } = req.body as {
      command?: string;
      targetDevice?: string;
      requireDirectorApproval?: boolean;
    };

    if (!command || !command.trim()) {
      res.status(400).json({
        success: false,
        message: 'Commande robotique manquante, Roi.',
      });
      return;
    }

    const cleanCmd = command.trim().slice(0, 120);
    const cleanDevice = targetDevice.trim().slice(0, 60) || 'YAMA-AUTO-01';
    const state = loadMemory();
    const uni = normalizeUniverseState(state.universe);
    const dir = normalizeDirectorState(state.director);
    const now = new Date().toISOString();

    let directorRequestId: string | undefined;
    let status: 'executed' | 'pending_director' = 'executed';

    if (requireDirectorApproval) {
      status = 'pending_director';
      const reqObj = createDirectorRequest({
        module: 'YAMA_AUTO',
        target_id: 1,
        action: 'vehicle_command',
        description: `Commande robotique/véhicule « ${cleanCmd} » vers ${cleanDevice} en attente de validation du Directeur.`,
        requestedBy: 'YAMA_ROBOTICS',
        payload: { targetDevice: cleanDevice, command: cleanCmd },
      });
      directorRequestId = reqObj.id;
      dir.requests.unshift(reqObj);
    }

    const logEntry = {
      id: `robo-${Date.now()}`,
      targetDevice: cleanDevice,
      command: cleanCmd,
      status,
      directorRequestId,
      createdAt: now,
    };

    uni.robotics_logs.unshift(logEntry);
    if (uni.robotics_logs.length > 50) {
      uni.robotics_logs = uni.robotics_logs.slice(0, 50);
    }
    state.universe = uni;
    state.director = dir;
    saveMemory(state);

    res.status(status === 'pending_director' ? 202 : 200).json({
      success: true,
      message:
        status === 'pending_director'
          ? `Commande « ${cleanCmd} » soumise au Mode Directeur (YAMA_AUTO).`
          : `Commande diagnostique « ${cleanCmd} » journalisée pour ${cleanDevice} (aucun matériel USB connecté côté serveur).`,
      log: logEntry,
    });
  });

  app.post('/api/universe/bridge/sync', (req, res) => {
    const user = getUser(req);
    const sharedSecret = process.env.YAMA_SHOP_API_SECRET;
    const signatureHeader =
      typeof req.headers['x-yama-signature'] === 'string'
        ? req.headers['x-yama-signature']
        : '';

    let signatureVerified = false;
    if (sharedSecret && signatureHeader) {
      const expectedSig = crypto
        .createHmac('sha256', sharedSecret)
        .update(JSON.stringify(req.body || {}))
        .digest('hex');
      if (signatureHeader.length === expectedSig.length) {
        signatureVerified = crypto.timingSafeEqual(
          Buffer.from(signatureHeader, 'utf8'),
          Buffer.from(expectedSig, 'utf8')
        );
      }
    }

    if (
      !signatureVerified &&
      (!user || (user.role !== 'director' && user.role !== 'admin'))
    ) {
      res.status(403).json({
        success: false,
        message: 'Synchronisation réservée au Propriétaire, au Directeur ou à une signature YAMA_SHOP_API_SECRET valide.',
      });
      return;
    }

    const state = loadMemory();
    const dir = normalizeDirectorState(state.director);
    const uni = normalizeUniverseState(state.universe);
    const now = new Date().toISOString();

    uni.last_sync_at = now;
    uni.sync_count += 1;
    state.universe = uni;
    saveMemory(state);

    res.json({
      success: true,
      syncedAt: now,
      syncCount: uni.sync_count,
      authMode: signatureVerified ? 'hmac_shared_secret' : 'director_session',
      shopSummary: {
        total: dir.shops.length,
        active: dir.shops.filter((s) => s.status === 'active').length,
        pending: dir.shops.filter((s) => s.status === 'pending').length,
      },
      roboticsEvents: uni.robotics_logs.length,
    });
  });

  // =============================================
  // YAMA PAYMENT ENGINE, COMMISSIONS & HIÉRARCHIE
  // =============================================
  app.get('/api/payment/commission', authenticateUser, (_req, res) => {
    const state = loadMemory();
    const fin = normalizeFinanceState(state.finance);
    res.json({
      success: true,
      commission: fin.settings.rate,
      currency: fin.commission_account.currency,
      mode: process.env.YAMA_PAYMENT_MODE || 'test',
      sellerCommissions: fin.seller_commissions,
      gateways: {
        aslan: {
          enabled:
            process.env.ASLAN_PAYMENTS_ENABLED === 'true' &&
            Boolean(process.env.ASLAN_API_URL) &&
            Boolean(process.env.ASLAN_API_KEY),
          configured: Boolean(process.env.ASLAN_API_URL && process.env.ASLAN_API_KEY),
        },
        chari: {
          enabled:
            process.env.CHARI_PAYMENTS_ENABLED === 'true' &&
            Boolean(process.env.CHARI_API_URL) &&
            Boolean(process.env.CHARI_API_KEY),
          configured: Boolean(process.env.CHARI_API_URL && process.env.CHARI_API_KEY),
        },
      },
    });
  });

  app.post(
    '/api/payment/commission',
    authenticateUser,
    yamaDirectorOperations,
    (req, res) => {
      const rate = Number(req.body?.rate);
      if (!Number.isFinite(rate) || rate < 1 || rate > 40) {
        res.status(400).json({
          success: false,
          message: 'Commission autorisée : 1 à 40 %.',
        });
        return;
      }

      const cleanRate = Math.round(rate * 100) / 100;
      const state = loadMemory();
      const fin = normalizeFinanceState(state.finance);
      fin.settings.rate = cleanRate;
      state.finance = fin;
      const director = getUser(req)!;
      yamaDirectorLog(state, director.id, 'SET_GLOBAL_COMMISSION', 'payment_settings', 1, {
        rate: cleanRate,
      });
      saveMemory(state);

      res.json({ success: true, commission: cleanRate });
    }
  );

  app.post(
    '/api/payment/seller-commission',
    authenticateUser,
    yamaDirectorOperations,
    (req, res) => {
      const sellerId = String(req.body?.sellerId || '').trim().slice(0, 80);
      const rate = Number(req.body?.rate);
      if (!sellerId) {
        res.status(400).json({ success: false, message: 'Vendeur obligatoire.' });
        return;
      }
      if (!Number.isFinite(rate) || rate < 0 || rate > 40) {
        res.status(400).json({
          success: false,
          message: 'Commission vendeur autorisée : 0 à 40 %.',
        });
        return;
      }

      const cleanRate = Math.round(rate * 100) / 100;
      const state = loadMemory();
      const fin = normalizeFinanceState(state.finance);
      const now = new Date().toISOString();
      const existing = fin.seller_commissions.find((s) => s.seller_id === sellerId);
      if (existing) {
        existing.commission_rate = cleanRate;
        existing.updated_at = now;
      } else {
        fin.seller_commissions.unshift({
          seller_id: sellerId,
          commission_rate: cleanRate,
          updated_at: now,
        });
      }
      state.finance = fin;
      saveMemory(state);

      res.json({
        success: true,
        sellerCommission: { seller_id: sellerId, commission_rate: cleanRate, updated_at: now },
      });
    }
  );

  app.post('/api/payment/calculate', authenticateUser, (req, res) => {
    try {
      const amount = Number(req.body?.amount);
      const state = loadMemory();
      const fin = normalizeFinanceState(state.finance);
      const percentage =
        req.body?.percentage !== undefined
          ? Number(req.body.percentage)
          : fin.settings.rate;
      const calc = yamaCalculateCommission(amount, percentage);
      res.json({
        success: true,
        rate: percentage,
        ...calc,
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message: error instanceof Error ? error.message : 'Calcul impossible.',
      });
    }
  });

  app.post('/api/payment/order', authenticateUser, (req, res) => {
    try {
      const { amount, sellerId, provider } = req.body as {
        amount?: unknown;
        sellerId?: unknown;
        provider?: unknown;
      };

      if (
        typeof provider !== 'string' ||
        !YAMA_PAYMENT_PROVIDERS.includes(provider as PaymentProvider)
      ) {
        res.status(400).json({
          success: false,
          message: 'Passerelle inconnue.',
        });
        return;
      }

      const cleanSellerId = typeof sellerId === 'string' ? sellerId.trim().slice(0, 80) : '';
      if (!cleanSellerId) {
        res.status(400).json({
          success: false,
          message: 'Vendeur obligatoire.',
        });
        return;
      }

      const state = loadMemory();
      const fin = normalizeFinanceState(state.finance);
      const sellerOverride = fin.seller_commissions.find(
        (s) => s.seller_id === cleanSellerId
      );
      const rate = sellerOverride ? sellerOverride.commission_rate : fin.settings.rate;
      const split = yamaCalculateCommission(Number(amount), rate, Boolean(sellerOverride));
      const orderId = crypto.randomUUID();

      const paymentRecord: YamaPaymentRecord = {
        id: orderId,
        seller_id: cleanSellerId,
        provider: provider as PaymentProvider,
        amount_cents: split.total,
        commission_cents: split.commission,
        seller_cents: split.seller,
        rate,
        currency: 'MAD',
        status: 'pending',
        provider_reference: null,
        created_at: new Date().toISOString(),
        paid_at: null,
      };

      fin.payments.unshift(paymentRecord);
      if (fin.payments.length > 500) {
        fin.payments = fin.payments.slice(0, 500);
      }
      state.finance = fin;
      saveMemory(state);

      res.status(201).json({
        success: true,
        orderId,
        provider,
        rate,
        currency: 'MAD',
        amount: split.total / 100,
        commission: split.commission / 100,
        sellerAmount: split.seller / 100,
        status: 'pending',
        message: 'Commande enregistrée. Paiement à initialiser.',
      });
    } catch (error) {
      res.status(400).json({
        success: false,
        message: error instanceof Error ? error.message : 'Erreur création commande.',
      });
    }
  });

  // Activer le paiement réel uniquement après intégration et validation des API officielles.
  app.post('/api/payment/start', authenticateUser, (req, res) => {
    const orderId = String(req.body?.orderId || '').trim();
    if (!orderId) {
      res.status(404).json({
        success: false,
        message: 'Commande introuvable.',
      });
      return;
    }

    const state = loadMemory();
    const fin = normalizeFinanceState(state.finance);
    const payment = fin.payments.find((p) => p.id === orderId);
    if (!payment) {
      res.status(404).json({
        success: false,
        message: 'Commande introuvable.',
      });
      return;
    }

    const prefix = payment.provider.toUpperCase();
    if (
      process.env[`${prefix}_PAYMENTS_ENABLED`] !== 'true' ||
      !process.env[`${prefix}_API_URL`] ||
      !process.env[`${prefix}_API_KEY`]
    ) {
      res.status(503).json({
        success: false,
        message: 'Passerelle non activée. Configuration officielle API requise.',
      });
      return;
    }

    res.status(501).json({
      success: false,
      message: 'Adaptateur officiel du prestataire à intégrer avant encaissement.',
    });
  });

  app.get(
    '/api/payment/dashboard',
    authenticateUser,
    yamaDirectorOperations,
    (_req, res) => {
      const state = loadMemory();
      const fin = normalizeFinanceState(state.finance);
      const paid = fin.payments.filter((p) => p.status === 'paid');
      const totalSalesCents = paid.reduce((sum, p) => sum + p.amount_cents, 0);
      const commissionsCents = paid.reduce((sum, p) => sum + p.commission_cents, 0);
      const sellersCents = paid.reduce((sum, p) => sum + p.seller_cents, 0);

      res.json({
        success: true,
        transactions: paid.length,
        totalSales: totalSalesCents / 100,
        yamaEarnings: commissionsCents / 100,
        sellerEarnings: sellersCents / 100,
        currency: fin.commission_account.currency,
        rate: fin.settings.rate,
        commissionAccount: {
          ...fin.commission_account,
          balance: fin.commission_account.balance_cents / 100,
        },
        payments: fin.payments.slice(0, 50),
        ledger: fin.ledger.slice(0, 50),
      });
    }
  );

  // YAMA — TABLEAU DE BORD FINANCIER (ADMIN + DIRECTEUR)
  app.get(
    '/api/yama/finance/overview',
    authenticateUser,
    yamaCanViewAll,
    (req, res) => {
      try {
        const user = getUser(req)!;
        const state = loadMemory();
        const fin = normalizeFinanceState(state.finance);
        const paid = fin.payments.filter((p) => p.status === 'paid');
        const totalSalesCents = paid.reduce((sum, p) => sum + p.amount_cents, 0);
        const commissionsCents = paid.reduce((sum, p) => sum + p.commission_cents, 0);
        const sellersCents = paid.reduce((sum, p) => sum + p.seller_cents, 0);

        res.json({
          success: true,
          authority: user.role,
          permissions: {
            viewAll: true,
            manageOperations: user.role === 'director' || user.role === 'admin',
            manageSystem: user.role === 'admin',
          },
          finance: {
            transactions: paid.length,
            pendingOrders: fin.payments.filter((p) => p.status === 'pending').length,
            totalSales: totalSalesCents / 100,
            yamaCommissions: commissionsCents / 100,
            sellerEarnings: sellersCents / 100,
            currency: fin.commission_account.currency,
            globalRate: fin.settings.rate,
            accountBalance: fin.commission_account.balance_cents / 100,
            mode: process.env.YAMA_PAYMENT_MODE || 'test',
          },
          gateways: {
            aslan: {
              enabled:
                process.env.ASLAN_PAYMENTS_ENABLED === 'true' &&
                Boolean(process.env.ASLAN_API_URL) &&
                Boolean(process.env.ASLAN_API_KEY),
            },
            chari: {
              enabled:
                process.env.CHARI_PAYMENTS_ENABLED === 'true' &&
                Boolean(process.env.CHARI_API_URL) &&
                Boolean(process.env.CHARI_API_KEY),
            },
          },
          sellerCommissions: fin.seller_commissions,
          payments: fin.payments.slice(0, 50),
          ledger: fin.ledger.slice(0, 50),
        });
      } catch {
        res.status(500).json({
          success: false,
          message: 'Erreur du tableau financier.',
        });
      }
    }
  );

  // OPÉRATIONS DU DIRECTEUR
  app.post(
    '/api/yama/director/operations',
    authenticateUser,
    yamaDirectorOperations,
    (req, res) => {
      const user = getUser(req)!;
      res.json({
        success: true,
        message: 'Autorisation de gestion accordée.',
        director: user.id,
      });
    }
  );

  // CONTRÔLE DE L'ADMINISTRATEUR
  app.get(
    '/api/yama/admin/control',
    authenticateUser,
    yamaAdminOnly,
    (_req, res) => {
      res.json({
        success: true,
        message: 'Accès administrateur principal.',
        authority: 'admin',
      });
    }
  );

  // VÉRIFICATION D'AUTORITÉ YAMA (admin / director)
  app.get('/api/yama/authority', yamaCheckAuthority, (req, res) => {
    const user = (req as RequestWithDirector).user!;
    res.json({
      success: true,
      authorized: true,
      user: {
        id: user.id,
        role: user.role,
      },
    });
  });

  // =============================================
  // YAMA — PERMISSIONS GRANULAIRES & CONTRÔLE RÔLES
  // =============================================
  // Tableau de bord : market.view (primary_admin, director, customer)
  app.get(
    '/api/yama/dashboard',
    authenticateUser,
    yamaAuthority.loadDatabaseUser,
    yamaAuthority.authorize('market.view'),
    (req, res) => {
      const yamaUser = (req as RequestWithDirector).yamaUser!;
      const permissions = YAMA_ACCESS[yamaUser.role] || [];
      const state = loadMemory();
      const auth = normalizeAuthorityState(state.authority);
      const canSeeDirectory =
        yamaUser.role === 'primary_admin' || yamaUser.role === 'director';

      res.json({
        success: true,
        userId: yamaUser.id,
        role: yamaUser.role,
        authority: yamaUser.role,
        permissions,
        access: 'granted',
        ...(canSeeDirectory
          ? {
              users: auth.users,
              logs: auth.logs.slice(0, 50),
            }
          : {}),
      });
    }
  );

  // Finances : finance.view (primary_admin, director)
  app.get(
    '/api/yama/finance',
    authenticateUser,
    yamaAuthority.loadDatabaseUser,
    yamaAuthority.authorize('finance.view'),
    (req, res) => {
      const yamaUser = (req as RequestWithDirector).yamaUser!;
      const state = loadMemory();
      const fin = normalizeFinanceState(state.finance);
      const paid = fin.payments.filter((p) => p.status === 'paid');
      res.json({
        success: true,
        authority: yamaUser.role,
        permission: 'finance.view',
        finance: {
          transactions: paid.length,
          totalSales: paid.reduce((s, p) => s + p.amount_cents, 0) / 100,
          yamaCommissions: paid.reduce((s, p) => s + p.commission_cents, 0) / 100,
          sellerEarnings: paid.reduce((s, p) => s + p.seller_cents, 0) / 100,
          currency: fin.commission_account.currency,
          globalRate: fin.settings.rate,
        },
      });
    }
  );

  // Paiements : payments.manage (primary_admin, director)
  app.post(
    '/api/yama/payments/manage',
    authenticateUser,
    yamaAuthority.loadDatabaseUser,
    yamaAuthority.authorize('payments.manage'),
    (req, res) => {
      const yamaUser = (req as RequestWithDirector).yamaUser!;
      const action = String(req.body?.action || 'verify').trim();
      res.json({
        success: true,
        authority: yamaUser.role,
        permission: 'payments.manage',
        action,
        message: 'Opération paiements autorisée.',
      });
    }
  );

  // Opérations techniques : technical.manage (primary_admin, director)
  app.post(
    '/api/yama/technical/manage',
    authenticateUser,
    yamaAuthority.loadDatabaseUser,
    yamaAuthority.authorize('technical.manage'),
    (req, res) => {
      const yamaUser = (req as RequestWithDirector).yamaUser!;
      const action = String(req.body?.action || 'diagnostic').trim();
      res.json({
        success: true,
        authority: yamaUser.role,
        permission: 'technical.manage',
        action,
        message: 'Opération technique autorisée.',
      });
    }
  );

  // Contrôle des autorités : authority.manage (primary_admin uniquement)
  app.post(
    '/api/yama/authority/manage',
    authenticateUser,
    yamaAuthority.loadDatabaseUser,
    yamaAuthority.authorize('authority.manage'),
    (req, res) => {
      const yamaUser = (req as RequestWithDirector).yamaUser!;
      const targetUserId = String(req.body?.userId || '').trim();
      const nextRole = String(req.body?.yama_role || '').trim() as YamaAuthorityRole;

      if (!targetUserId || !VALID_AUTHORITY_ROLES.includes(nextRole)) {
        res.status(400).json({
          success: false,
          message: 'Identifiant utilisateur et rôle valide requis (primary_admin, director, customer).',
        });
        return;
      }

      const state = loadMemory();
      const auth = normalizeAuthorityState(state.authority);
      const target = auth.users.find((u) => u.id === targetUserId);
      if (!target) {
        res.status(404).json({
          success: false,
          message: 'Compte utilisateur introuvable.',
        });
        return;
      }

      if (
        target.yama_role === 'primary_admin' &&
        nextRole !== 'primary_admin' &&
        auth.users.filter((u) => u.yama_role === 'primary_admin').length <= 1
      ) {
        res.status(400).json({
          success: false,
          message: 'Impossible de rétrograder le dernier administrateur principal.',
        });
        return;
      }

      const previousRole = target.yama_role;
      const now = new Date().toISOString();
      target.yama_role = nextRole;
      target.updated_at = now;

      const logEntry = {
        id: auth.logs.reduce((m, l) => Math.max(m, l.id), 0) + 1,
        user_id: target.id,
        action: `ROLE_CHANGE:${previousRole}->${nextRole}`,
        performed_by: yamaUser.id,
        created_at: now,
      };
      auth.logs.unshift(logEntry);
      auth.logs = auth.logs.slice(0, 100);
      state.authority = auth;
      saveMemory(state);

      res.json({
        success: true,
        message: `Rôle YAMA mis à jour : ${previousRole} → ${nextRole}.`,
        user: target,
        log: logEntry,
        users: auth.users,
        logs: auth.logs.slice(0, 50),
      });
    }
  );

  // Paramètres applicatifs YAMA (`settings.view` / `settings.manage`)
  app.get(
    '/api/yama/settings',
    authenticateUser,
    yamaAuthority.loadDatabaseUser,
    yamaAuthorize('settings.view'),
    (_req, res) => {
      const state = loadMemory();
      const settings = normalizeYamaSettings(state.yama_settings);
      res.json({
        success: true,
        settings,
      });
    }
  );

  app.put(
    '/api/yama/settings',
    authenticateUser,
    yamaAuthority.loadDatabaseUser,
    yamaAuthorize('settings.manage'),
    (req, res) => {
      const yamaUser = (req as RequestWithDirector).yamaUser!;
      const key = String(req.body?.key || '').trim().slice(0, 80);
      const value = req.body?.value;

      if (!key || typeof value !== 'string') {
        res.status(400).json({
          success: false,
          message: 'Clé et valeur texte du paramètre requises.',
        });
        return;
      }

      const state = loadMemory();
      const settings = normalizeYamaSettings(state.yama_settings);
      const target = settings.find((s) => s.key === key);
      if (!target) {
        res.status(404).json({
          success: false,
          message: 'Paramètre introuvable.',
        });
        return;
      }

      const now = new Date().toISOString();
      target.value = value.trim().slice(0, 200);
      target.updated_at = now;
      target.updated_by = yamaUser.id;
      state.yama_settings = settings;
      saveMemory(state);

      res.json({
        success: true,
        message: 'Accès autorisé aux paramètres. Configuration mise à jour.',
        setting: target,
        settings,
      });
    }
  );

  // Ensure unmatched /api/* routes always return JSON (never HTML fallback)
  app.use('/api', (_req, res) => {
    res.status(404).json({
      success: false,
      message: 'Route API introuvable.',
    });
  });

  const httpServer = http.createServer(app);

  // Vite middleware in dev / static files in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexPath = path.join(distPath, 'index.html');

    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );

    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          const base = path.basename(filePath);
          if (
            base === 'index.html' ||
            base === 'sw.js' ||
            base === 'registerSW.js' ||
            base === 'manifest.webmanifest'
          ) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          }
        },
      })
    );

    app.get('*', (req, res) => {
      // Never return HTML for missing JS/CSS/media assets (prevents MIME white-screen errors)
      if (
        req.path.startsWith('/assets/') ||
        /\.(js|mjs|css|map|png|jpg|jpeg|svg|ico|webp|woff2?|json|webmanifest)$/i.test(
          req.path
        )
      ) {
        res.status(404).type('text/plain').send('Ressource introuvable.');
        return;
      }

      if (!fs.existsSync(indexPath)) {
        res
          .status(503)
          .type('text/plain')
          .send('Application en cours de compilation. Rechargez dans un instant.');
        return;
      }

      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(indexPath);
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`YAMA server listening on http://localhost:${PORT}`);
  });
}

startServer();
