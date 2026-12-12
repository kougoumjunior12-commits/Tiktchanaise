import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertCircle,
  Brain,
  Car,
  Check,
  Copy,
  Cpu,
  FolderTree,
  Laptop,
  Link2,
  Plug,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Tablet,
  Terminal,
  Trash2,
  Usb,
} from 'lucide-react';
import { apiRequest } from '../lib/apiRequest';
import type {
  ConnectedDeviceRecord,
  DevicePermissionStatus,
  DeviceType,
  DirectorUser,
  RoboticsCommandLog,
  SecurityEventRecord,
  UniverseIntegrationRecord,
  YamaMemoryEntry,
} from '../types';

interface SerialPortLike {
  open: (options: { baudRate: number }) => Promise<void>;
  close: () => Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}

interface UniverseStatusPayload {
  appName: string;
  directorRole: string;
  shopApiUrl: string;
  sharedSecretConfigured: boolean;
  jwtSecretConfigured: boolean;
  geminiConfigured: boolean;
  shops: { total: number; active: number; pending: number };
  pendingDirectorRequests: number;
  pendingSecurityAlerts: number;
  roboticsLogs: RoboticsCommandLog[];
  lastSyncAt: string | null;
  syncCount: number;
  connectedDevices: ConnectedDeviceRecord[];
  memories: YamaMemoryEntry[];
  securityEvents: SecurityEventRecord[];
  integrations: UniverseIntegrationRecord[];
}

const TERMUX_INSTALL = `pkg update && pkg install python termux-api mpv nano -y
pip install google-genai edge-tts pyserial`;

const PYTHON_BRIDGE_SCRIPT = `import asyncio
import json
import os
import serial
from google import genai
import edge_tts

# Pont Matériel & Voix YAMA (Termux / Linux / PC)
client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
VOIX_YAMA = "fr-FR-HenriNeural"

# 1. Connexion série (Arduino / ESP32 / Robot)
PORT_SERIE = "/dev/ttyUSB0"  # Adapter selon le câble (COM3 sous Windows)
BAUD = 9600

def connecter_robot():
    try:
        return serial.Serial(PORT_SERIE, BAUD, timeout=1)
    except Exception as e:
        print(f"Roi, aucun matériel détecté sur {PORT_SERIE} : {e}")
        return None

async def parler(texte: str):
    print(f"YAMA : {texte}")
    communicate = edge_tts.Communicate(texte, VOIX_YAMA, rate="+4%")
    await communicate.save("yama_voix.mp3")
    os.system("mpv --no-video yama_voix.mp3 >/dev/null 2>&1")

async def main():
    robot = connecter_robot()
    if robot is None:
        await parler("Roi, le pont matériel n'est pas encore branché en USB. Je reste prêt.")
    else:
        await parler("Roi, liaison série active avec le contrôleur.")

if __name__ == "__main__":
    asyncio.run(main())`;

const UNIVERSE_FILES: { id: string; label: string; content: string }[] = [
  {
    id: 'tree',
    label: 'Arborescence YAMA-UNIVERSE',
    content: `YAMA-UNIVERSE/
├── YAMA-SHOP/                 (Port 3000 - Commerce & Boutiques)
│   ├── backend/
│   │   ├── server.js
│   │   ├── package.json
│   │   ├── .env
│   │   └── schema.sql
│   └── frontend/
│       └── index.html
│
└── YAMA-ROBOTICS/             (Port 4000 - IA, Robotique & Gouvernance)
    ├── backend/
    │   ├── server.js
    │   ├── package.json
    │   ├── .env
    │   └── schema.sql
    └── frontend/
        └── index.html`,
  },
  {
    id: 'pkg',
    label: 'YAMA-ROBOTICS/package.json',
    content: `{
  "name": "yama-robotics",
  "version": "1.0.0",
  "private": true,
  "type": "module",
  "description": "YAMA ROI - Intelligence robotique et compagnon numérique",
  "main": "server.js",
  "scripts": {
    "start": "node server.js",
    "dev": "node --watch server.js"
  },
  "engines": {
    "node": ">=20"
  },
  "dependencies": {
    "@google/genai": "^2.32.0",
    "better-sqlite3": "^12.2.0",
    "cookie-parser": "^1.4.7",
    "cors": "^2.8.5",
    "dotenv": "^16.4.7",
    "express": "^5.1.0",
    "express-rate-limit": "^8.0.1",
    "google-auth-library": "^10.2.0",
    "helmet": "^8.1.0",
    "jsonwebtoken": "^9.0.2"
  }
}`,
  },
  {
    id: 'env',
    label: 'YAMA-ROBOTICS/.env.example',
    content: `PORT=4000
NODE_ENV=development
APP_NAME=YAMA_ROBOTICS

APP_ORIGIN=http://localhost:4000

GOOGLE_CLIENT_ID=TON_CLIENT_ID_GOOGLE
GOOGLE_CLIENT_SECRET=TON_CLIENT_SECRET_GOOGLE
GOOGLE_CALLBACK_URL=http://localhost:4000/auth/google/callback

GEMINI_API_KEY=TA_CLE_GEMINI
GEMINI_MODEL=gemini-2.5-flash

JWT_SECRET=REMPLACER_PAR_UN_SECRET_ALEATOIRE_LONG_MIN_32_CHARS
DIRECTOR_EMAIL=

YAMA_SHOP_API_URL=http://localhost:3000/api
YAMA_SHOP_API_SECRET=REMPLACER_PAR_UN_SECRET_PARTAGE

DATABASE_PATH=./yama-robotics.sqlite

COOKIE_NAME=yama_session
SESSION_DAYS=7`,
  },
  {
    id: 'schema',
    label: 'YAMA-UNIVERSE/schema.sql',
    content: `-- Base YAMA-UNIVERSE (Boutiques, Décisions, Sécurité & Anti-Intrusion)
CREATE TABLE IF NOT EXISTS director_decisions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  director_id INTEGER NOT NULL,
  module TEXT NOT NULL,
  target_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  description TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS security_alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  target TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  reviewed_by INTEGER,
  reviewed_at DATETIME,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS security_account_locks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  identifier_hash TEXT NOT NULL UNIQUE,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
);`,
  },
  {
    id: 'robotics-schema',
    label: 'YAMA-ROBOTICS/schema.sql',
    content: `PRAGMA foreign_keys = ON;

-- UTILISATEURS
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    google_sub TEXT UNIQUE,
    email TEXT NOT NULL UNIQUE,
    display_name TEXT,
    picture_url TEXT,
    role TEXT NOT NULL DEFAULT 'user'
        CHECK(role IN ('user', 'director', 'admin')),
    status TEXT NOT NULL DEFAULT 'active'
        CHECK(status IN ('active', 'blocked', 'pending', 'suspended')),
    suspended_at DATETIME,
    suspended_by INTEGER,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CONVERSATIONS
CREATE TABLE IF NOT EXISTS conversations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT DEFAULT 'Conversation avec YAMA',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- MESSAGES
CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    conversation_id INTEGER NOT NULL,
    sender TEXT NOT NULL
        CHECK(sender IN ('user', 'yama', 'system')),
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
);

-- MEMOIRES VALIDEES DE YAMA
CREATE TABLE IF NOT EXISTS memories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    memory_key TEXT NOT NULL,
    memory_value TEXT NOT NULL,
    approved INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE(user_id, memory_key)
);

-- APPAREILS CONNECTES (TELEPHONE, PC, VOITURE, ETC.)
CREATE TABLE IF NOT EXISTS connected_devices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    device_name TEXT NOT NULL,
    device_type TEXT NOT NULL
        CHECK(device_type IN ('phone', 'computer', 'car', 'tablet', 'other')),
    device_identifier TEXT NOT NULL,
    permission_status TEXT NOT NULL DEFAULT 'pending'
        CHECK(permission_status IN ('pending', 'authorized', 'revoked')),
    last_seen TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- JOURNAL DES EVENEMENTS DE SECURITE
CREATE TABLE IF NOT EXISTS security_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    event_type TEXT NOT NULL,
    description TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info'
        CHECK(severity IN ('info', 'warning', 'critical')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
);

-- TENTATIVES DE CONNEXION
CREATE TABLE IF NOT EXISTS login_attempts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT,
    ip_address TEXT,
    success INTEGER NOT NULL DEFAULT 0,
    attempted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- INTEGRATIONS
CREATE TABLE IF NOT EXISTS integrations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    provider TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending', 'connected', 'revoked')),
    permissions TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- INDEX POUR PERFORMANCE
CREATE INDEX IF NOT EXISTS idx_conversations_user_id ON conversations(user_id);
CREATE INDEX IF NOT EXISTS idx_messages_conversation_id ON messages(conversation_id);
CREATE INDEX IF NOT EXISTS idx_memories_user_id ON memories(user_id);
CREATE INDEX IF NOT EXISTS idx_devices_user_id ON connected_devices(user_id);
CREATE INDEX IF NOT EXISTS idx_security_events_user_id ON security_events(user_id);`,
  },
  {
    id: 'robotics-server',
    label: 'YAMA-ROBOTICS/server.js',
    content: `import "dotenv/config";
import express from "express";
import helmet from "helmet";
import cors from "cors";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import Database from "better-sqlite3";
import jwt from "jsonwebtoken";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { OAuth2Client } from "google-auth-library";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 4000);
const PRODUCTION = process.env.NODE_ENV === "production";

for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GEMINI_API_KEY", "JWT_SECRET", "DIRECTOR_EMAIL"]) {
  if (!process.env[key]) {
    console.error("Configuration manquante :", key);
    process.exit(1);
  }
}
if (process.env.JWT_SECRET.length < 32) {
  throw new Error("JWT_SECRET doit contenir au moins 32 caractères.");
}

const APP_ORIGIN = process.env.APP_ORIGIN || \`http://localhost:\${PORT}\`;
const CALLBACK_URL = process.env.GOOGLE_CALLBACK_URL || \`http://localhost:\${PORT}/auth/google/callback\`;
const COOKIE_NAME = process.env.COOKIE_NAME || "yama_session";
const SESSION_DAYS = Number(process.env.SESSION_DAYS || 7);

app.disable("x-powered-by");
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
      connectSrc: ["'self'", "https:"],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(cors({ origin: APP_ORIGIN, credentials: true, methods: ["GET", "POST", "PATCH", "DELETE"], allowedHeaders: ["Content-Type", "X-Yama-Request"] }));
app.use(cookieParser());
app.use(express.json({ limit: "100kb" }));
app.use(express.static(path.join(__dirname, "../frontend")));

app.use("/auth", rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, standardHeaders: "draft-8", legacyHeaders: false }));
app.use("/api", rateLimit({ windowMs: 60 * 1000, limit: 60, standardHeaders: "draft-8", legacyHeaders: false }));

app.use((req, res, next) => {
  if (!["POST", "PATCH", "PUT", "DELETE"].includes(req.method) || req.path === "/auth/google/callback") return next();
  const origin = req.get("Origin");
  if (origin && origin !== APP_ORIGIN) return res.status(403).json({ success: false, message: "Origine non autorisée." });
  if (req.get("X-Yama-Request") !== "1") return res.status(403).json({ success: false, message: "Requête protégée refusée." });
  next();
});

const db = new Database(process.env.DATABASE_PATH || path.join(__dirname, "yama-robotics.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8"));

// Vérifier et ajouter les colonnes sans écraser les données
const userColumns = db.prepare("PRAGMA table_info(users)").all().map((column) => column.name);
if (!userColumns.includes("status")) {
  db.exec("ALTER TABLE users ADD COLUMN status TEXT NOT NULL DEFAULT 'active'");
}
if (!userColumns.includes("suspended_at")) {
  db.exec("ALTER TABLE users ADD COLUMN suspended_at DATETIME");
}
if (!userColumns.includes("suspended_by")) {
  db.exec("ALTER TABLE users ADD COLUMN suspended_by INTEGER");
}

const google = new OAuth2Client(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, CALLBACK_URL);
const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

function getUser(req) {
  if (!req.user) return null;
  return {
    id: req.user.id,
    name: req.user.display_name,
    email: req.user.email,
    role: req.user.role
  };
}

function authenticate(req, res, next) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) return res.status(401).json({ success: false, message: "Connexion Google nécessaire." });
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET, { issuer: "yama-robotics", audience: "yama-client" });
    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(decoded.userId);
    if (!user || user.status !== "active") throw new Error("Utilisateur non autorisé.");
    req.user = user;
    next();
  } catch {
    res.clearCookie(COOKIE_NAME, { path: "/" });
    return res.status(401).json({ success: false, message: "Session expirée. Reconnecte-toi." });
  }
}

function requireDirector(req, res, next) {
  if (req.user.role !== "director") return res.status(403).json({ success: false, message: "Autorité directeur requise." });
  next();
}

app.get("/health", (_req, res) => {
  res.json({ success: true, service: "YAMA ROBOTICS", status: "online", version: "1.0.0", timestamp: new Date().toISOString() });
});

app.get("/auth/google", (_req, res) => {
  const state = jwt.sign({ purpose: "google_oauth", nonce: crypto.randomBytes(24).toString("hex") }, process.env.JWT_SECRET, { expiresIn: "10m" });
  res.redirect(google.generateAuthUrl({ access_type: "online", scope: ["openid", "email", "profile"], state, prompt: "select_account" }));
});

app.get("/auth/google/callback", async (req, res) => {
  try {
    const { code, state, error } = req.query;
    if (error || !code || !state) return res.status(400).send("Connexion Google annulée ou invalide.");
    jwt.verify(String(state), process.env.JWT_SECRET);
    const { tokens } = await google.getToken(String(code));
    if (!tokens.id_token) throw new Error("Identité Google absente.");
    const ticket = await google.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID });
    const profile = ticket.getPayload();
    if (!profile?.sub || !profile?.email || profile.email_verified !== true) throw new Error("Compte Google non vérifié.");
    const email = profile.email.toLowerCase();
    const directorEmail = process.env.DIRECTOR_EMAIL.toLowerCase();
    const role = email === directorEmail ? "director" : "user";
    db.prepare(\`
      INSERT INTO users (google_sub, email, display_name, picture_url, role, status)
      VALUES (?, ?, ?, ?, ?, 'active')
      ON CONFLICT(email) DO UPDATE SET
        google_sub = excluded.google_sub,
        display_name = excluded.display_name,
        picture_url = excluded.picture_url,
        role = CASE WHEN lower(users.email) = lower(?) THEN 'director' ELSE users.role END,
        updated_at = CURRENT_TIMESTAMP
    \`).run(profile.sub, email, profile.name || "Utilisateur YAMA", profile.picture || null, role, directorEmail);
    const user = db.prepare("SELECT * FROM users WHERE email = ?").get(email);
    if (!user || user.status !== "active") return res.status(403).send("Compte YAMA désactivé.");
    const sessionToken = jwt.sign({ userId: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: \`\${SESSION_DAYS}d\`, issuer: "yama-robotics", audience: "yama-client" });
    res.cookie(COOKIE_NAME, sessionToken, { httpOnly: true, secure: PRODUCTION, sameSite: "lax", maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000, path: "/" });
    res.redirect("/");
  } catch (err) {
    console.error("Google Auth:", err.message);
    res.status(401).send("Authentification Google impossible.");
  }
});

/* =========================================
   YAMA ROI — IDENTITÉ ET SESSION GOOGLE
   À placer après la définition de authenticate
   ========================================= */
app.get("/api/me", authenticate, (req, res) => {
  try {
    const user = getUser(req);
    if (!user) {
      return res.status(401).json({ success: false, message: "Session utilisateur introuvable." });
    }
    res.json({
      success: true,
      user: { id: user.id, name: user.name, email: user.email, role: user.role }
    });
  } catch (error) {
    console.error("YAMA SESSION:", error.message);
    res.status(500).json({ success: false, message: "Impossible de vérifier la session." });
  }
});

app.post("/api/director/devices/:id/authorize", authenticate, requireDirector, (req, res) => {
  const deviceId = Number(req.params.id);
  if (!Number.isSafeInteger(deviceId)) return res.status(400).json({ success: false, message: "Identifiant invalide." });
  const result = db.prepare("UPDATE connected_devices SET permission_status = 'authorized' WHERE id = ?").run(deviceId);
  db.prepare("INSERT INTO security_events (user_id, event_type, description, severity) VALUES (?, ?, ?, ?)").run(req.user.id, "DEVICE_AUTHORIZATION", \`Autorisation appareil \${deviceId}\`, "warning");
  res.json({ success: result.changes > 0, message: result.changes ? "Appareil autorisé." : "Appareil introuvable." });
});

app.get("/api/director/admins", authenticate, requireDirector, (_req, res) => {
  const admins = db.prepare("SELECT id, role, status, created_at, suspended_at, suspended_by FROM users WHERE role = 'admin' ORDER BY id DESC").all();
  res.json({ success: true, authority: "director", total: admins.length, admins });
});

app.patch("/api/director/admins/:id/suspend", authenticate, requireDirector, (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isSafeInteger(id) || id <= 0) return res.status(400).json({ success: false, message: "Identifiant invalide." });
  const suspend = db.transaction(() => {
    const admin = db.prepare("SELECT id, role, status FROM users WHERE id = ?").get(id);
    if (!admin || admin.role !== "admin") return { error: "Administrateur introuvable." };
    if (admin.status === "suspended") return { error: "Compte déjà suspendu." };
    db.prepare("UPDATE users SET status = 'suspended', suspended_at = CURRENT_TIMESTAMP, suspended_by = ? WHERE id = ?").run(req.user.id, id);
    return { success: true };
  });
  const result = suspend();
  if (result.error) return res.status(400).json({ success: false, message: result.error });
  res.json({ success: true, authority: "director", message: "Administrateur suspendu.", adminId: id });
});

const server = app.listen(PORT, () => console.log(\`YAMA ROBOTICS actif sur http://localhost:\${PORT}\`));
process.on("SIGTERM", () => server.close(() => { db.close(); process.exit(0); }));`,
  },
];

export function HardwareBridgeView() {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [serialPort, setSerialPort] = useState<SerialPortLike | null>(null);
  const [serialStatus, setSerialStatus] = useState<string>(
    'Aucun périphérique physique relié à cette session navigateur.'
  );
  const [command, setCommand] = useState('STATUS');

  // YAMA-UNIVERSE state
  const [universe, setUniverse] = useState<UniverseStatusPayload | null>(null);
  const [loadingUniverse, setLoadingUniverse] = useState(true);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [roboDevice, setRoboDevice] = useState('YAMA-AUTO-01');
  const [roboCommand, setRoboCommand] = useState('DIAGNOSTIC_CAPTEURS');
  const [requireDirector, setRequireDirector] = useState(false);
  const [roboFeedback, setRoboFeedback] = useState<string | null>(null);
  const [selectedBlueprint, setSelectedBlueprint] = useState(UNIVERSE_FILES[0].id);

  // Connected devices, memories, integrations & feedback
  const [universeFeedback, setUniverseFeedback] = useState<{
    tone: 'ok' | 'error';
    text: string;
  } | null>(null);
  const [deviceName, setDeviceName] = useState('');
  const [deviceType, setDeviceType] = useState<DeviceType>('phone');
  const [deviceIdentifier, setDeviceIdentifier] = useState('');
  const [memoryKey, setMemoryKey] = useState('');
  const [memoryValue, setMemoryValue] = useState('');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [healthStatus, setHealthStatus] = useState<{
    status: string;
    version: string;
  } | null>(null);

  const isWebSerialSupported =
    typeof navigator !== 'undefined' && 'serial' in navigator;

  const ensureSessionInitialized = useCallback(async () => {
    try {
      const meData = await apiRequest<{ user: DirectorUser | null }>('/api/director/me');
      if (!meData.user) {
        await apiRequest('/api/director/session', {
          method: 'POST',
          body: JSON.stringify({ role: 'director' }),
        });
      }
    } catch {
      // ignore
    }
  }, []);

  const loadUniverseStatus = useCallback(async () => {
    setLoadingUniverse(true);
    try {
      const [data, hData] = await Promise.all([
        apiRequest<{ success?: boolean; universe?: UniverseStatusPayload }>(
          '/api/universe/status'
        ),
        apiRequest<{ status?: string; version?: string }>('/health').catch(() => null),
      ]);
      if (data.universe) {
        setUniverse(data.universe);
      }
      if (hData) {
        setHealthStatus({
          status: hData.status || 'online',
          version: hData.version || '1.0.0',
        });
      }
    } catch {
      // ignore
    } finally {
      setLoadingUniverse(false);
    }
  }, []);

  useEffect(() => {
    void ensureSessionInitialized().then(() => loadUniverseStatus());
  }, [ensureSessionInitialized, loadUniverseStatus]);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore
    }
  };

  const handleConnectUsb = async () => {
    if (!isWebSerialSupported) {
      setSerialStatus(
        'Web Serial API non disponible dans ce navigateur. Utilisez Chrome/Edge sur ordinateur ou le script Python Termux ci-dessous.'
      );
      return;
    }

    try {
      const navSerial = (navigator as unknown as {
        serial: { requestPort: () => Promise<SerialPortLike> };
      }).serial;
      const port = await navSerial.requestPort();
      await port.open({ baudRate: 9600 });
      setSerialPort(port);
      setSerialStatus('Liaison USB série ouverte à 9600 bauds.');
    } catch (err: unknown) {
      setSerialStatus(
        err instanceof Error
          ? `Connexion annulée ou impossible : ${err.message}`
          : 'Connexion USB annulée.'
      );
    }
  };

  const handleSendSerial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!serialPort?.writable || !command.trim()) return;
    try {
      const writer = serialPort.writable.getWriter();
      const encoder = new TextEncoder();
      await writer.write(encoder.encode(`${command.trim()}\n`));
      writer.releaseLock();
      setSerialStatus(`Commande "${command.trim()}" transmise sur le port série.`);
    } catch (err: unknown) {
      setSerialStatus(
        err instanceof Error ? `Erreur d'envoi : ${err.message}` : 'Échec transmission série.'
      );
    }
  };

  const handleDisconnectUsb = async () => {
    if (!serialPort) return;
    try {
      await serialPort.close();
    } finally {
      setSerialPort(null);
      setSerialStatus('Port série fermé proprement.');
    }
  };

  const handleSyncBridge = async () => {
    setSyncMessage(null);
    try {
      await apiRequest('/api/director/session', {
        method: 'POST',
        body: JSON.stringify({ role: 'director' }),
      });

      const data = await apiRequest<{
        success?: boolean;
        message?: string;
        syncCount?: number;
        shopSummary?: { total: number; active: number; pending: number };
      }>('/api/universe/bridge/sync', {
        method: 'POST',
        body: JSON.stringify({ source: 'YAMA_ROBOTICS' }),
      });
      setSyncMessage(
        `Pont synchronisé (#${data.syncCount}) · ${data.shopSummary?.active || 0} boutique(s) active(s), ${data.shopSummary?.pending || 0} en attente.`
      );
      await loadUniverseStatus();
    } catch (err: unknown) {
      setSyncMessage(err instanceof Error ? err.message : 'Erreur synchronisation.');
    }
  };

  const handleDispatchRobotics = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roboCommand.trim()) return;
    setRoboFeedback(null);
    try {
      const data = await apiRequest<{ success?: boolean; message?: string }>(
        '/api/robotics/command',
        {
          method: 'POST',
          body: JSON.stringify({
            targetDevice: roboDevice.trim() || 'YAMA-AUTO-01',
            command: roboCommand.trim(),
            requireDirectorApproval: requireDirector,
          }),
        }
      );
      setRoboFeedback(data.message || 'Commande enregistrée.');
      await loadUniverseStatus();
    } catch (err: unknown) {
      setRoboFeedback(err instanceof Error ? err.message : 'Erreur commande robotique.');
    }
  };

  const handleRegisterDevice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deviceName.trim()) return;
    setBusyAction('add-device');
    setUniverseFeedback(null);
    try {
      const data = await apiRequest<{
        success?: boolean;
        message?: string;
        device?: ConnectedDeviceRecord;
      }>('/api/universe/devices', {
        method: 'POST',
        body: JSON.stringify({
          device_name: deviceName.trim(),
          device_type: deviceType,
          device_identifier: deviceIdentifier.trim(),
        }),
      });
      setDeviceName('');
      setDeviceIdentifier('');
      setUniverseFeedback({
        tone: 'ok',
        text: `Appareil « ${data.device?.device_name} » enregistré en attente d’autorisation.`,
      });
      await loadUniverseStatus();
    } catch (err: unknown) {
      setUniverseFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur lors de l’ajout de l’appareil.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeviceStatus = async (id: number, permission_status: DevicePermissionStatus) => {
    setBusyAction(`dev-${id}`);
    setUniverseFeedback(null);
    try {
      await apiRequest(`/api/universe/devices/${id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ permission_status }),
      });
      setUniverseFeedback({
        tone: 'ok',
        text: `Statut de l’appareil #${id} mis à jour : ${permission_status}.`,
      });
      await loadUniverseStatus();
    } catch (err: unknown) {
      setUniverseFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Action réservée au Directeur.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memoryKey.trim() || !memoryValue.trim()) return;
    setBusyAction('add-memory');
    setUniverseFeedback(null);
    try {
      const data = await apiRequest<{
        success?: boolean;
        message?: string;
        memory?: YamaMemoryEntry;
      }>('/api/universe/memories', {
        method: 'POST',
        body: JSON.stringify({
          memory_key: memoryKey.trim(),
          memory_value: memoryValue.trim(),
        }),
      });
      setMemoryKey('');
      setMemoryValue('');
      setUniverseFeedback({
        tone: 'ok',
        text:
          data.memory?.approved === 1
            ? `Mémoire « ${data.memory.memory_key} » enregistrée et active pour YAMA IA.`
            : `Mémoire « ${data.memory?.memory_key} » enregistrée en attente d’approbation Directeur.`,
      });
      await loadUniverseStatus();
    } catch (err: unknown) {
      setUniverseFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur enregistrement mémoire.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMemory = async (mem: YamaMemoryEntry) => {
    setBusyAction(`mem-${mem.id}`);
    setUniverseFeedback(null);
    try {
      const nextApproved: 0 | 1 = mem.approved === 1 ? 0 : 1;
      await apiRequest(`/api/universe/memories/${mem.id}/approve`, {
        method: 'PATCH',
        body: JSON.stringify({ approved: nextApproved }),
      });
      setUniverseFeedback({
        tone: 'ok',
        text:
          nextApproved === 1
            ? `Mémoire « ${mem.memory_key} » approuvée et injectée dans YAMA IA.`
            : `Mémoire « ${mem.memory_key} » suspendue.`,
      });
      await loadUniverseStatus();
    } catch (err: unknown) {
      setUniverseFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Action réservée au Directeur.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteMemory = async (id: number) => {
    setBusyAction(`del-mem-${id}`);
    setUniverseFeedback(null);
    try {
      await apiRequest(`/api/universe/memories/${id}`, {
        method: 'DELETE',
      });
      setUniverseFeedback({ tone: 'ok', text: 'Mémoire supprimée.' });
      await loadUniverseStatus();
    } catch (err: unknown) {
      setUniverseFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Action réservée au Directeur.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleIntegrationStatus = async (
    id: number,
    status: 'pending' | 'connected' | 'revoked'
  ) => {
    setBusyAction(`int-${id}`);
    setUniverseFeedback(null);
    try {
      await apiRequest(`/api/universe/integrations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setUniverseFeedback({
        tone: 'ok',
        text: `Intégration #${id} mise à jour : ${status}.`,
      });
      await loadUniverseStatus();
    } catch (err: unknown) {
      setUniverseFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Action réservée au Directeur.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const renderDeviceIcon = (type: DeviceType) => {
    switch (type) {
      case 'phone':
        return <Smartphone className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'computer':
        return <Laptop className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'car':
        return <Car className="w-4 h-4 text-amber-400 shrink-0" />;
      case 'tablet':
        return <Tablet className="w-4 h-4 text-amber-400 shrink-0" />;
      default:
        return <Cpu className="w-4 h-4 text-amber-400 shrink-0" />;
    }
  };

  const activeFile =
    UNIVERSE_FILES.find((f) => f.id === selectedBlueprint) || UNIVERSE_FILES[0];

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-8">
        <section className="pb-6 border-b border-slate-800/80 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-100">
              YAMA-UNIVERSE · Pont Matériel &amp; Robotique
            </h1>
            <p className="text-sm text-slate-400 mt-1 max-w-2xl">
              Passerelle unifiée entre <strong>YAMA-ROBOTICS</strong>, <strong>YAMA-SHOP</strong>, le Mode Directeur et vos ports matériels locaux (Web Serial USB / Termux Python).
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSyncBridge()}
            className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-bold flex items-center gap-2 shrink-0"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>Synchroniser YAMA-SHOP ↔ YAMA-ROBOTICS</span>
          </button>
        </section>

        {syncMessage && (
          <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/40 text-xs text-emerald-200 flex items-center justify-between gap-3">
            <span>{syncMessage}</span>
            <button
              type="button"
              onClick={() => setSyncMessage(null)}
              className="underline text-emerald-300"
            >
              Fermer
            </button>
          </div>
        )}

        {/* YAMA-UNIVERSE Live Status & Robotics Dispatcher */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                <span>État YAMA-UNIVERSE</span>
              </h2>
              <button
                type="button"
                onClick={() => void loadUniverseStatus()}
                aria-label="Actualiser l'état Universe"
                className="p-1.5 rounded-md border border-slate-800 text-slate-400 hover:text-amber-400"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingUniverse ? 'animate-spin' : ''}`} />
              </button>
            </div>

            {universe && (
              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                  <span className="text-slate-400">Service actif</span>
                  <span className="font-mono text-amber-400">
                    {universe.appName}
                    {healthStatus ? ` · ${healthStatus.status} v${healthStatus.version}` : ''}
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                  <span className="text-slate-400">Boutiques YAMA-SHOP</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {universe.shops.active} active(s) · {universe.shops.pending} en attente
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                  <span className="text-slate-400">Décisions Directeur</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {universe.pendingDirectorRequests} en attente
                  </span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                  <span className="text-slate-400">Alertes Super Sécurité</span>
                  <span className="font-mono text-slate-200 tabular-nums">
                    {universe.pendingSecurityAlerts} active(s)
                  </span>
                </div>
                <div className="flex justify-between py-1.5">
                  <span className="text-slate-400">Synchronisations Pont</span>
                  <span className="font-mono text-emerald-400 tabular-nums">
                    {universe.syncCount}
                  </span>
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => void handleDispatchRobotics(e)}
            className="lg:col-span-7 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Cpu className="w-4 h-4 text-amber-400" />
              <span>File de commandes YAMA-ROBOTICS (`YAMA_AUTO`)</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="robo-device" className="text-xs text-slate-400">
                  Périphérique cible
                </label>
                <input
                  id="robo-device"
                  type="text"
                  value={roboDevice}
                  onChange={(e) => setRoboDevice(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="robo-cmd" className="text-xs text-slate-400">
                  Commande
                </label>
                <input
                  id="robo-cmd"
                  type="text"
                  value={roboCommand}
                  onChange={(e) => setRoboCommand(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={requireDirector}
                  onChange={(e) => setRequireDirector(e.target.checked)}
                  className="accent-amber-500"
                />
                <span>Action protégée (`vehicle_command`) → valider dans Mode Directeur</span>
              </label>

              <button
                type="submit"
                disabled={!roboCommand.trim()}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-bold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Envoyer</span>
              </button>
            </div>

            {roboFeedback && (
              <p className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-amber-300">
                {roboFeedback}
              </p>
            )}

            {universe && universe.roboticsLogs.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-slate-800/80 max-h-36 overflow-y-auto">
                {universe.roboticsLogs.slice(0, 5).map((log) => (
                  <div
                    key={log.id}
                    className="flex items-center justify-between gap-2 text-[11px] font-mono text-slate-400"
                  >
                    <span className="truncate">
                      <span className="text-slate-200">{log.targetDevice}</span> · {log.command}
                    </span>
                    <span
                      className={
                        log.status === 'pending_director'
                          ? 'text-amber-400 shrink-0'
                          : 'text-emerald-400 shrink-0'
                      }
                    >
                      {log.status === 'pending_director' ? 'En attente Directeur' : 'Journalisé'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </form>
        </section>

        {/* YAMA-ROBOTICS : Appareils connectés & Mémoires validées */}
        {universeFeedback && (
          <div
            className={`p-3.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${
              universeFeedback.tone === 'ok'
                ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-200'
                : 'bg-red-500/10 border-red-500/40 text-red-200'
            }`}
          >
            <span>{universeFeedback.text}</span>
            <button
              type="button"
              onClick={() => setUniverseFeedback(null)}
              className="underline shrink-0"
            >
              Fermer
            </button>
          </div>
        )}

        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Appareils Connectés (connected_devices) */}
          <div className="lg:col-span-6 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-amber-400" />
                <span>Appareils connectés (`connected_devices`)</span>
              </h2>
              <span className="text-[11px] font-mono text-slate-400">
                {universe?.connectedDevices.length || 0} enregistré(s)
              </span>
            </div>

            <form
              onSubmit={(e) => void handleRegisterDevice(e)}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2"
            >
              <input
                type="text"
                value={deviceName}
                onChange={(e) => setDeviceName(e.target.value)}
                placeholder="Nom (ex: Android Roi, OBD-II)"
                className="sm:col-span-5 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
              <select
                value={deviceType}
                onChange={(e) => setDeviceType(e.target.value as DeviceType)}
                className="sm:col-span-3 px-2.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              >
                <option value="phone">Téléphone</option>
                <option value="computer">Ordinateur</option>
                <option value="car">Voiture</option>
                <option value="tablet">Tablette</option>
                <option value="other">Autre</option>
              </select>
              <input
                type="text"
                value={deviceIdentifier}
                onChange={(e) => setDeviceIdentifier(e.target.value)}
                placeholder="Identifiant"
                className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
              />
              <button
                type="submit"
                disabled={!deviceName.trim() || busyAction === 'add-device'}
                className="sm:col-span-12 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F17] text-xs font-bold"
              >
                Inscrire l’appareil (statut initial : pending)
              </button>
            </form>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {(universe?.connectedDevices || []).map((dev) => (
                <div
                  key={dev.id}
                  className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800/90 flex flex-col gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      {renderDeviceIcon(dev.device_type)}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-100 truncate">
                          {dev.device_name}
                        </p>
                        <p className="text-[11px] font-mono text-slate-400 truncate">
                          {dev.device_type} · {dev.device_identifier}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase shrink-0 ${
                        dev.permission_status === 'authorized'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                          : dev.permission_status === 'revoked'
                          ? 'bg-red-500/15 text-red-300 border border-red-500/40'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {dev.permission_status}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {dev.permission_status !== 'authorized' && (
                      <button
                        type="button"
                        disabled={busyAction === `dev-${dev.id}`}
                        onClick={() => void handleDeviceStatus(dev.id, 'authorized')}
                        className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-[11px] font-medium"
                      >
                        Autoriser
                      </button>
                    )}
                    {dev.permission_status !== 'revoked' && (
                      <button
                        type="button"
                        disabled={busyAction === `dev-${dev.id}`}
                        onClick={() => void handleDeviceStatus(dev.id, 'revoked')}
                        className="px-2.5 py-1 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-200 text-[11px] font-medium"
                      >
                        Révoquer
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Mémoires Validées de YAMA (memories) */}
          <div className="lg:col-span-6 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Brain className="w-4 h-4 text-amber-400" />
                <span>Mémoires validées de YAMA (`memories`)</span>
              </h2>
              <span className="text-[11px] font-mono text-emerald-400">
                {(universe?.memories || []).filter((m) => m.approved === 1).length} active(s)
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              Les mémoires approuvées (<code className="text-amber-300">approved = 1</code>) sont injectées en direct dans les instructions système de YAMA IA.
            </p>

            <form
              onSubmit={(e) => void handleAddMemory(e)}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2"
            >
              <input
                type="text"
                value={memoryKey}
                onChange={(e) => setMemoryKey(e.target.value)}
                placeholder="Clé (ex: priorite_semaine)"
                className="sm:col-span-4 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-100"
              />
              <input
                type="text"
                value={memoryValue}
                onChange={(e) => setMemoryValue(e.target.value)}
                placeholder="Valeur persistante pour YAMA"
                className="sm:col-span-8 px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs text-slate-100"
              />
              <button
                type="submit"
                disabled={!memoryKey.trim() || !memoryValue.trim() || busyAction === 'add-memory'}
                className="sm:col-span-12 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-[#0B0F17] text-xs font-bold"
              >
                Enregistrer la mémoire
              </button>
            </form>

            <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
              {(universe?.memories || []).map((mem) => (
                <div
                  key={mem.id}
                  className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800/90 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-mono font-semibold text-amber-300 truncate">
                        {mem.memory_key}
                      </p>
                      <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">
                        {mem.memory_value}
                      </p>
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono shrink-0 ${
                        mem.approved === 1
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}
                    >
                      {mem.approved === 1 ? 'Approuvée' : 'En attente'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busyAction === `mem-${mem.id}`}
                      onClick={() => void handleToggleMemory(mem)}
                      className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px]"
                    >
                      {mem.approved === 1 ? 'Suspendre' : 'Approuver'}
                    </button>
                    <button
                      type="button"
                      disabled={busyAction === `del-mem-${mem.id}`}
                      onClick={() => void handleDeleteMemory(mem.id)}
                      aria-label={`Supprimer mémoire ${mem.memory_key}`}
                      className="p-1 rounded text-slate-500 hover:text-red-400"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Intégrations locales & Journal des événements de sécurité */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Plug className="w-4 h-4 text-amber-400" />
              <span>Intégrations (`integrations`)</span>
            </h2>
            <div className="space-y-2.5">
              {(universe?.integrations || []).map((integ) => (
                <div
                  key={integ.id}
                  className="p-3 rounded-lg bg-[#0B0F17] border border-slate-800/90 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-slate-100">
                      {integ.provider}
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase ${
                        integ.status === 'connected'
                          ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                          : integ.status === 'revoked'
                          ? 'bg-red-500/15 text-red-300 border border-red-500/40'
                          : 'bg-amber-500/15 text-amber-300 border border-amber-500/40'
                      }`}
                    >
                      {integ.status}
                    </span>
                  </div>
                  <p className="text-[11px] font-mono text-slate-400">{integ.permissions}</p>
                  <div className="flex gap-1.5">
                    {integ.status !== 'connected' && (
                      <button
                        type="button"
                        disabled={busyAction === `int-${integ.id}`}
                        onClick={() => void handleIntegrationStatus(integ.id, 'connected')}
                        className="px-2.5 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-[11px]"
                      >
                        Connecter
                      </button>
                    )}
                    {integ.status !== 'revoked' && (
                      <button
                        type="button"
                        disabled={busyAction === `int-${integ.id}`}
                        onClick={() => void handleIntegrationStatus(integ.id, 'revoked')}
                        className="px-2.5 py-1 rounded bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-red-200 text-[11px]"
                      >
                        Révoquer
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3">
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Activity className="w-4 h-4 text-amber-400" />
              <span>Journal des événements (`security_events`)</span>
            </h2>
            {(!universe?.securityEvents || universe.securityEvents.length === 0) ? (
              <p className="text-xs text-slate-400">
                Aucun événement enregistré pour l’instant.
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {universe.securityEvents.map((ev) => (
                  <div
                    key={ev.id}
                    className="p-2.5 rounded-lg bg-[#0B0F17] border border-slate-800/90 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <span
                        className={`inline-block font-mono text-[10px] uppercase mr-2 ${
                          ev.severity === 'critical'
                            ? 'text-red-400'
                            : ev.severity === 'warning'
                            ? 'text-amber-400'
                            : 'text-sky-400'
                        }`}
                      >
                        [{ev.severity}] {ev.event_type}
                      </span>
                      <p className="text-slate-200 mt-0.5">{ev.description}</p>
                    </div>
                    <span className="text-[10px] font-mono text-slate-500 shrink-0">
                      {new Date(ev.created_at).toLocaleTimeString('fr-FR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Live Browser Web Serial Check */}
        <section className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Usb className="w-4 h-4 text-amber-400" />
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Liaison USB directe (Web Serial API)
                </h2>
              </div>
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                <span>{serialStatus}</span>
              </p>
            </div>

            {!serialPort ? (
              <button
                type="button"
                onClick={() => void handleConnectUsb()}
                className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-sm font-semibold whitespace-nowrap shrink-0"
              >
                Relier un appareil USB
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleDisconnectUsb()}
                className="px-4 py-2 rounded-lg bg-red-500/15 border border-red-500/40 text-red-300 text-sm font-semibold whitespace-nowrap shrink-0"
              >
                Déconnecter USB
              </button>
            )}
          </div>

          {serialPort && (
            <form onSubmit={(e) => void handleSendSerial(e)} className="flex items-center gap-2 pt-2">
              <input
                type="text"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder="Ex: AVANCE, STOP, CAPTEUR"
                className="flex-1 px-3.5 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 font-mono text-sm text-slate-100"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-sm font-medium"
              >
                Envoyer commande
              </button>
            </form>
          )}
        </section>

        {/* Architecture & Templates YAMA-UNIVERSE */}
        <section className="p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <FolderTree className="w-4 h-4 text-amber-400" />
              <span>Architecture &amp; Modèles YAMA-UNIVERSE (`YAMA-SHOP` + `YAMA-ROBOTICS`)</span>
            </h2>
            <button
              type="button"
              onClick={() => void handleCopy(`uni-${activeFile.id}`, activeFile.content)}
              className="flex items-center gap-1.5 text-xs text-slate-300 hover:text-amber-400"
            >
              {copiedKey === `uni-${activeFile.id}` ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copié</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copier le fichier</span>
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {UNIVERSE_FILES.map((file) => (
              <button
                key={file.id}
                type="button"
                onClick={() => setSelectedBlueprint(file.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-mono transition-colors ${
                  selectedBlueprint === file.id
                    ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                    : 'bg-[#0B0F17] border border-slate-800 text-slate-400 hover:text-slate-100'
                }`}
              >
                {file.label}
              </button>
            ))}
          </div>

          <pre className="p-4 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-200 overflow-x-auto max-h-80 leading-relaxed">
            <code>{activeFile.content}</code>
          </pre>
        </section>

        {/* Termux & Python Bridge */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Terminal className="w-4 h-4 text-amber-400" />
                Commandes Termux (Android)
              </h2>
              <button
                type="button"
                onClick={() => void handleCopy('termux', TERMUX_INSTALL)}
                className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-100"
              >
                {copiedKey === 'termux' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copier</span>
                  </>
                )}
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              Pour exécuter le pont robot local avec voix française sur téléphone Android via Termux :
            </p>
            <pre className="p-3.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-200 overflow-x-auto">
              <code>{TERMUX_INSTALL}</code>
            </pre>
          </div>

          <div className="lg:col-span-7 p-6 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-amber-400" />
                Script local Python (yama_bridge.py)
              </h2>
              <button
                type="button"
                onClick={() => void handleCopy('py', PYTHON_BRIDGE_SCRIPT)}
                className="flex items-center gap-1 text-xs text-slate-400 hover:text-slate-100"
              >
                {copiedKey === 'py' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-400">Copié</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copier</span>
                  </>
                )}
              </button>
            </div>
            <pre className="p-3.5 rounded-lg bg-[#0B0F17] border border-slate-800 text-xs font-mono text-slate-200 overflow-x-auto max-h-80 leading-relaxed">
              <code>{PYTHON_BRIDGE_SCRIPT}</code>
            </pre>
          </div>
        </section>
      </div>
    </div>
  );
}
