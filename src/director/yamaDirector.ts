import type {
  DirectorRequestRecord,
  DirectorUser,
  ProtectedAction,
  YamaModule,
} from '../types';

export const YAMA_MODULES: readonly YamaModule[] = [
  'YAMA_IA',
  'YAMA_VOICE',
  'YAMA_SUPER_SECURITY',
  'YAMA_AUTO',
  'YAMA_PHONE',
  'YAMA_SHOP',
  'YAMA_MARKET',
  'YAMA_SELLERS',
  'YAMA_CLIENTS',
  'YAMA_PAYMENTS',
  'YAMA_WALLET',
  'YAMA_DELIVERY',
  'YAMA_ORDERS',
  'YAMA_SUPPORT',
  'YAMA_MESSAGING',
  'YAMA_ADMIN',
  'YAMA_STATISTICS',
  'YAMA_NOTIFICATIONS',
  'YAMA_PERMISSIONS',
] as const;

export const PROTECTED_ACTIONS: readonly ProtectedAction[] = [
  'payment',
  'refund',
  'wallet_transfer',
  'account_deletion',
  'seller_suspension',
  'vehicle_command',
  'security_configuration',
  'privilege_change',
] as const;

export const YAMA_DIRECTOR = {
  name: 'YAMA MODE DIRECTEUR',
  status: 'active',
  modules: YAMA_MODULES,
  directorRole: 'director' as const,
  protectedActions: PROTECTED_ACTIONS,
  canDecide(user: DirectorUser | null | undefined): user is DirectorUser {
    return Boolean(user && (user.role === 'director' || user.role === 'admin'));
  },
};

export function createDirectorRequest({
  module,
  target_id = 1,
  action,
  description,
  requestedBy,
  payload = {},
}: {
  module: YamaModule;
  target_id?: number;
  action: string;
  description: string;
  requestedBy: string;
  payload?: Record<string, unknown>;
}): DirectorRequestRecord {
  if (!YAMA_DIRECTOR.modules.includes(module)) {
    throw new Error('Module YAMA non autorisé.');
  }

  const id =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID()
      : `req-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;

  return {
    id,
    module,
    target_id,
    action,
    description,
    requestedBy,
    payload,
    status: 'pending',
    createdAt: new Date().toISOString(),
    decidedBy: null,
    decidedAt: null,
  };
}

export function approveDirectorRequest(
  request: DirectorRequestRecord | null | undefined,
  user: DirectorUser | null | undefined
): DirectorRequestRecord {
  if (!YAMA_DIRECTOR.canDecide(user)) {
    throw new Error('Seul le directeur peut prendre cette décision.');
  }
  if (!request || request.status !== 'pending') {
    throw new Error("Cette demande n'est plus disponible.");
  }

  request.status = 'approved';
  request.decidedBy = user.id;
  request.decidedAt = new Date().toISOString();
  return request;
}

export function rejectDirectorRequest(
  request: DirectorRequestRecord | null | undefined,
  user: DirectorUser | null | undefined
): DirectorRequestRecord {
  if (!YAMA_DIRECTOR.canDecide(user)) {
    throw new Error('Accès réservé au directeur.');
  }
  if (!request || request.status !== 'pending') {
    throw new Error('Demande déjà traitée.');
  }

  request.status = 'rejected';
  request.decidedBy = user.id;
  request.decidedAt = new Date().toISOString();
  return request;
}
