import { useState } from 'react';
import { Code2, Copy, Check, Plus, Trash2, Sparkles, TrendingUp } from 'lucide-react';
import type {
  ChatMode,
  ProjectNote,
  StrategyDashboardState,
  YamaMemoryState,
} from '../types';
import { StrategyDashboardPanel } from './StrategyDashboardPanel';

interface CodeProjectsViewProps {
  notes: ProjectNote[];
  strategyDashboard?: StrategyDashboardState;
  onStrategySaved: (newState: YamaMemoryState) => void;
  onCreateNote: (
    titre: string,
    categorie: ProjectNote['categorie'],
    contenu: string
  ) => Promise<void>;
  onDeleteNote: (id: string) => Promise<void>;
  onAskYamaCode: (prompt: string, mode: ChatMode) => void;
}

const CATEGORIES: ('Tout' | ProjectNote['categorie'])[] = [
  'Tout',
  'Yama Shop',
  'Python / Termux',
  'Sécurité Web',
  'Stratégie',
];

export function CodeProjectsView({
  notes,
  strategyDashboard,
  onStrategySaved,
  onCreateNote,
  onDeleteNote,
  onAskYamaCode,
}: CodeProjectsViewProps) {
  const [subView, setSubView] = useState<'modules' | 'strategie'>('modules');
  const [filter, setFilter] = useState<'Tout' | ProjectNote['categorie']>('Tout');
  const [titre, setTitre] = useState('');
  const [categorie, setCategorie] = useState<ProjectNote['categorie']>('Yama Shop');
  const [contenu, setContenu] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [quickPrompt, setQuickPrompt] = useState('');

  const filtered = filter === 'Tout' ? notes : notes.filter((n) => n.categorie === filter);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titre.trim() || !contenu.trim() || saving) return;
    setSaving(true);
    try {
      await onCreateNote(titre.trim(), categorie, contenu.trim());
      setTitre('');
      setContenu('');
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 sm:px-8 py-6">
      <div className="max-w-5xl mx-auto flex flex-col gap-6">
        {/* Header & Direct Code Launcher */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-800/80">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-100">
              Code & Projets du Roi
            </h1>
            <p className="text-sm text-slate-400 mt-1">
              Référentiel technique pour Yama Shop, scripts Python, durcissement HTML/JS et plans d’action.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!quickPrompt.trim()) return;
              onAskYamaCode(quickPrompt.trim(), 'code');
              setQuickPrompt('');
            }}
            className="flex items-center gap-2 w-full md:w-auto"
          >
            <input
              type="text"
              value={quickPrompt}
              onChange={(e) => setQuickPrompt(e.target.value)}
              placeholder="Demander un module à YAMA…"
              className="flex-1 md:w-72 px-3.5 py-2 rounded-lg bg-[#131A26] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100 placeholder:text-slate-500"
            />
            <button
              type="submit"
              disabled={!quickPrompt.trim()}
              className="px-4 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              <span>Générer</span>
            </button>
          </form>
        </section>

        {/* Sub-view Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#131A26] border border-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubView('modules')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subView === 'modules'
                ? 'bg-amber-500 text-[#0B0F17]'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <Code2 className="w-3.5 h-3.5" />
            <span>Modules &amp; Notes</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('strategie')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              subView === 'strategie'
                ? 'bg-amber-500 text-[#0B0F17]'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>Tableau Stratégique : Golfe vs HK</span>
          </button>
        </div>

        {subView === 'strategie' ? (
          <StrategyDashboardPanel
            dashboard={strategyDashboard}
            onStrategySaved={onStrategySaved}
            onAskYamaStrategy={(prompt) => onAskYamaCode(prompt, 'strategie')}
          />
        ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Create Note / Snippet Form */}
          <form
            onSubmit={(e) => void handleSave(e)}
            className="lg:col-span-5 p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-4"
          >
            <h2 className="font-display text-base font-semibold text-slate-100 flex items-center gap-2">
              <Code2 className="w-4 h-4 text-amber-400" />
              Enregistrer un module ou mémo
            </h2>

            <div className="space-y-1.5">
              <label htmlFor="note-title" className="text-xs text-slate-400">
                Titre du module
              </label>
              <input
                id="note-title"
                type="text"
                value={titre}
                onChange={(e) => setTitre(e.target.value)}
                placeholder="Ex: Validation panier Yama Shop"
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="note-cat" className="text-xs text-slate-400">
                Projet / Domaine
              </label>
              <select
                id="note-cat"
                value={categorie}
                onChange={(e) => setCategorie(e.target.value as ProjectNote['categorie'])}
                className="w-full px-3 py-2 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-sm text-slate-100"
              >
                <option value="Yama Shop">Yama Shop</option>
                <option value="Python / Termux">Python / Termux</option>
                <option value="Sécurité Web">Sécurité Web</option>
                <option value="Stratégie">Stratégie</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="note-body" className="text-xs text-slate-400">
                Code ou spécification
              </label>
              <textarea
                id="note-body"
                rows={6}
                value={contenu}
                onChange={(e) => setContenu(e.target.value)}
                placeholder="Collez votre code HTML, JS, Python ou vos notes…"
                className="w-full p-3 rounded-lg bg-[#0B0F17] border border-slate-800 focus:border-amber-500/70 focus:outline-none text-xs font-mono text-slate-200 leading-relaxed"
              />
            </div>

            <button
              type="submit"
              disabled={!titre.trim() || !contenu.trim() || saving}
              className="w-full py-2.5 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-[#0B0F17] text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Enregistrer dans la mémoire</span>
            </button>
          </form>

          {/* Saved Snippets List */}
          <div className="lg:col-span-7 flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#131A26] border border-slate-800 rounded-lg self-start">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    filter === cat
                      ? 'bg-slate-800 text-amber-400'
                      : 'text-slate-400 hover:text-slate-100'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            {filtered.length === 0 ? (
              <div className="p-8 rounded-xl bg-[#131A26] border border-slate-800 text-center space-y-2">
                <p className="text-sm text-slate-300">
                  Aucun module enregistré dans cette catégorie.
                </p>
                <p className="text-xs text-slate-500">
                  Ajoutez un extrait à gauche ou enregistrez un bloc de code depuis le Dialogue.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-4">
                {filtered.map((note) => (
                  <article
                    key={note.id}
                    className="p-5 rounded-xl bg-[#131A26] border border-slate-800/90 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                          <span className="text-amber-400 font-medium">{note.categorie}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {new Date(note.date).toLocaleDateString('fr-FR')}
                          </span>
                        </div>
                        <h3 className="font-display text-base font-semibold text-slate-100">
                          {note.titre}
                        </h3>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopy(note.id, note.contenu)}
                          className="p-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-300 hover:text-white"
                          aria-label="Copier le contenu"
                        >
                          {copiedId === note.id ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onDeleteNote(note.id)}
                          className="p-2 rounded-lg bg-[#0B0F17] border border-slate-800 text-slate-400 hover:text-red-400"
                          aria-label="Supprimer le module"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    <pre className="p-3.5 rounded-lg bg-[#0B0F17] border border-slate-800/80 overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed whitespace-pre-wrap">
                      <code>{note.contenu}</code>
                    </pre>
                  </article>
                ))}
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  );
}
