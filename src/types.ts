export type ViewTab = 'dialogue' | 'cyber' | 'code' | 'hardware' | 'directeur';

export type ChatMode = 'general' | 'cyber' | 'code' | 'strategie' | 'professeur';

export type SecurityLevel = 'Débutant' | 'Intermédiaire' | 'Pro';

export type ProfessorSubject =
  | 'ia'
  | 'bigdata'
  | 'cyber'
  | 'python'
  | 'marches'
  | 'economie';

export type ProfessorLevel = 'Débutant' | 'Intermédiaire' | 'Expert';

export interface ChatMessage {
  id: string;
  role: 'roi' | 'yama';
  text: string;
  timestamp: string;
  mode?: ChatMode;
}

export interface CyberLesson {
  jour: number;
  niveau: SecurityLevel;
  titre: string;
  module: string;
  concept: string;
  exemple_concret: string;
  exercice_pratique: string;
  indice: string;
}

export interface ProjectNote {
  id: string;
  titre: string;
  categorie: 'Yama Shop' | 'Python / Termux' | 'Sécurité Web' | 'Stratégie';
  contenu: string;
  date: string;
}

export interface CyberExam {
  id: string;
  titre: string;
  date: string; // YYYY-MM-DD
  heure: string; // HH:mm
  niveau: SecurityLevel;
  sujets: string;
  statut: 'planifie' | 'reussi';
}

export type YamaModule =
  | 'YAMA_IA'
  | 'YAMA_VOICE'
  | 'YAMA_SUPER_SECURITY'
  | 'YAMA_AUTO'
  | 'YAMA_PHONE'
  | 'YAMA_SHOP'
  | 'YAMA_MARKET'
  | 'YAMA_SELLERS'
  | 'YAMA_CLIENTS'
  | 'YAMA_PAYMENTS'
  | 'YAMA_WALLET'
  | 'YAMA_DELIVERY'
  | 'YAMA_ORDERS'
  | 'YAMA_SUPPORT'
  | 'YAMA_MESSAGING'
  | 'YAMA_ADMIN'
  | 'YAMA_STATISTICS'
  | 'YAMA_NOTIFICATIONS'
  | 'YAMA_PERMISSIONS';

export type ProtectedAction =
  | 'payment'
  | 'refund'
  | 'wallet_transfer'
  | 'account_deletion'
  | 'seller_suspension'
  | 'vehicle_command'
  | 'security_configuration'
  | 'privilege_change';

export interface DirectorUser {
  id: number;
  name: string;
  email?: string;
  role: 'director' | 'admin' | 'user';
}

export interface DirectorRequestRecord {
  id: string;
  module: YamaModule;
  target_id: number;
  action: string;
  description: string;
  requestedBy: string;
  payload: Record<string, unknown>;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  decidedBy: number | null;
  decidedAt: string | null;
}

export interface DirectorDecisionRecord {
  id: number;
  director_id: number;
  module: YamaModule;
  target_id: number;
  action: string;
  description: string;
  created_at: string;
}

export interface YamaShopRecord {
  id: number;
  name: string;
  owner_id: number;
  owner_name: string;
  category: string;
  status: 'pending' | 'active' | 'rejected';
  created_at: string;
}

export interface YamaNotificationRecord {
  id: number;
  user_id: number;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface AdminAccountRecord {
  id: number;
  name: string;
  email: string;
  role: 'admin';
  status: 'active' | 'suspended';
  created_at: string;
  suspended_at: string | null;
  suspended_by: number | null;
}

export interface YamaDirectorState {
  requests: DirectorRequestRecord[];
  decisions: DirectorDecisionRecord[];
  shops: YamaShopRecord[];
  notifications: YamaNotificationRecord[];
  admins?: AdminAccountRecord[];
}

export type SecurityAlertCategory =
  | 'PHISHING'
  | 'SUSPICIOUS_LINK'
  | 'LOGIN_FAILURE'
  | 'UNAUTHORIZED_ACCESS'
  | 'SECURITY_INCIDENT'
  | 'login_protection';

export type SecuritySeverity = 'low' | 'medium' | 'high' | 'critical';

export type SecurityAlertStatus =
  | 'pending'
  | 'investigating'
  | 'reviewed'
  | 'resolved'
  | 'false_positive';

export interface SecurityAlertRecord {
  id: number;
  user_id: number | null;
  category: SecurityAlertCategory;
  severity: SecuritySeverity;
  title: string;
  description: string;
  target?: string | null;
  status: SecurityAlertStatus;
  reviewed_by: number | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface SecurityLoginEventRecord {
  id: number;
  user_id: number | null;
  identifier_hash: string;
  ip_hash: string | null;
  event_type: 'LOGIN_FAILURE' | 'LOGIN_SUCCESS';
  success: number;
  created_at: string;
}

export interface SecurityAccountLockRecord {
  id: number;
  identifier_hash: string;
  user_id: number | null;
  failed_attempts: number;
  locked_until: string | null;
  reason: string;
  updated_at: string;
}

export interface YamaSecurityState {
  alerts: SecurityAlertRecord[];
  login_events: SecurityLoginEventRecord[];
  account_locks: SecurityAccountLockRecord[];
}

export interface RoboticsCommandLog {
  id: string;
  targetDevice: string;
  command: string;
  status: 'executed' | 'pending_director' | 'blocked';
  directorRequestId?: string;
  createdAt: string;
}

export type DeviceType = 'phone' | 'computer' | 'car' | 'tablet' | 'other';
export type DevicePermissionStatus = 'pending' | 'authorized' | 'revoked';

export interface ConnectedDeviceRecord {
  id: number;
  user_id: number;
  device_name: string;
  device_type: DeviceType;
  device_identifier: string;
  permission_status: DevicePermissionStatus;
  last_seen: string | null;
  created_at: string;
}

export interface YamaMemoryEntry {
  id: number;
  user_id: number;
  memory_key: string;
  memory_value: string;
  approved: 0 | 1;
  created_at: string;
  updated_at: string;
}

export interface SecurityEventRecord {
  id: number;
  user_id: number | null;
  event_type: string;
  description: string;
  severity: 'info' | 'warning' | 'critical';
  created_at: string;
}

export interface UniverseIntegrationRecord {
  id: number;
  user_id: number;
  provider: string;
  status: 'pending' | 'connected' | 'revoked';
  permissions: string;
  created_at: string;
}

export interface YamaUniverseState {
  robotics_logs: RoboticsCommandLog[];
  last_sync_at: string | null;
  sync_count: number;
  connected_devices?: ConnectedDeviceRecord[];
  memories?: YamaMemoryEntry[];
  security_events?: SecurityEventRecord[];
  integrations?: UniverseIntegrationRecord[];
}

export type MarketTrend = 'neutre' | 'haussier' | 'baissier';

export interface StrategyDashboardState {
  tendanceGolfe: MarketTrend;
  tendanceHk: MarketTrend;
  notesRoi: string;
  updatedAt: string | null;
}

export type PaymentProvider = 'aslan' | 'chari';
export type PaymentStatus = 'pending' | 'paid' | 'failed' | 'refunded';

export interface YamaPaymentSettings {
  id: 1;
  rate: number;
}

export interface YamaPaymentRecord {
  id: string;
  seller_id: string;
  provider: PaymentProvider;
  amount_cents: number;
  commission_cents: number;
  seller_cents: number;
  rate: number;
  currency: 'MAD';
  status: PaymentStatus;
  provider_reference: string | null;
  created_at: string;
  paid_at: string | null;
}

export interface YamaCommissionAccount {
  id: 1;
  currency: 'MAD';
  balance_cents: number;
}

export interface YamaSellerCommission {
  seller_id: string;
  commission_rate: number;
  updated_at: string;
}

export interface YamaCommissionLedgerEntry {
  id: number;
  order_id: string;
  seller_id: string;
  sale_cents: number;
  commission_cents: number;
  seller_cents: number;
  rate: number;
  currency: 'MAD';
  created_at: string;
}

export interface YamaFinanceState {
  settings: YamaPaymentSettings;
  commission_account: YamaCommissionAccount;
  seller_commissions: YamaSellerCommission[];
  payments: YamaPaymentRecord[];
  ledger: YamaCommissionLedgerEntry[];
}

export type YamaAuthorityRole = 'primary_admin' | 'director' | 'customer';

export interface YamaAuthorityUserRecord {
  id: string;
  name: string;
  email: string;
  yama_role: YamaAuthorityRole;
  updated_at: string;
}

export interface YamaAuthorityLogRecord {
  id: number;
  user_id: string;
  action: string;
  performed_by: string;
  created_at: string;
}

export interface YamaAuthorityState {
  users: YamaAuthorityUserRecord[];
  logs: YamaAuthorityLogRecord[];
}

export interface YamaSettingRecord {
  key: string;
  label: string;
  value: string;
  updated_at: string;
  updated_by: string | null;
}

export interface ProfessorCourse {
  id: string;
  subject: ProfessorSubject;
  level: ProfessorLevel;
  titre: string;
  objectif: string;
  modules: string[];
  created_at: string;
}

export interface ProfessorLesson {
  id: string;
  subject: ProfessorSubject;
  level: ProfessorLevel;
  titre: string;
  explication_simple: string;
  structure_cours: string[];
  exemple_concret: string;
  exercice: string;
  indice: string;
  completed: boolean;
  created_at: string;
}

export interface ProfessorExerciseAttempt {
  id: string;
  subject: ProfessorSubject;
  level: ProfessorLevel;
  question: string;
  reponse_eleve: string;
  score: number;
  valide: boolean;
  correction_detaillee: string;
  explication_solution: string;
  created_at: string;
}

export interface ProfessorExamQuestion {
  question: string;
  reponse_attendue: string;
}

export interface ProfessorExamResult {
  id: string;
  subject: ProfessorSubject;
  level: ProfessorLevel;
  titre: string;
  questions: ProfessorExamQuestion[];
  reponses_eleve: string[];
  score: number;
  mention: string;
  commentaire_prof: string;
  created_at: string;
}

export interface ProfessorLibraryItem {
  id: string;
  subject: ProfessorSubject;
  level: ProfessorLevel;
  titre: string;
  resume: string;
  points_cles: string[];
  created_at: string;
}

export interface ProfessorState {
  niveau_actif: ProfessorLevel;
  matiere_active: ProfessorSubject;
  courses: ProfessorCourse[];
  lessons: ProfessorLesson[];
  exercise_history: ProfessorExerciseAttempt[];
  exam_results: ProfessorExamResult[];
  library: ProfessorLibraryItem[];
  voice_sessions_count: number;
}

export interface YamaMemoryState {
  jour_securite: number;
  niveau: SecurityLevel;
  lecons_validees: number[];
  historique: ChatMessage[];
  notes_projets: ProjectNote[];
  lecons_cache: Record<string, CyberLesson>;
  examens: CyberExam[];
  director?: YamaDirectorState;
  security?: YamaSecurityState;
  universe?: YamaUniverseState;
  strategy_dashboard?: StrategyDashboardState;
  finance?: YamaFinanceState;
  authority?: YamaAuthorityState;
  yama_settings?: YamaSettingRecord[];
  professor?: ProfessorState;
}

export interface VerifyExerciseResult {
  valide: boolean;
  retour_yama: string;
  state: YamaMemoryState;
}
