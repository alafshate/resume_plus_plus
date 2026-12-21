import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileText,
  LayoutDashboard,
  LibraryBig,
  Loader2,
  Settings2,
  Target,
} from 'lucide-react';
import { WorkspaceProvider, useWorkspace } from './lib/workspace';
import { Notice } from './components/common';
import Dashboard from './views/Dashboard';
import LibraryView from './views/LibraryView';
import ImportView, { emptyImport, type ImportState } from './views/ImportView';
import Resumes from './views/Resumes';
import Builder from './views/Builder';
import Tailoring from './views/Tailoring';
import Settings from './views/Settings';

export type View =
  | { name: 'dashboard' | 'library' | 'import' | 'resumes' | 'settings' }
  | { name: 'builder'; id: string }
  | { name: 'tailoring'; id?: string };
export type Go = (view: View) => void;

const NAV = [
  { name: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, also: [] },
  { name: 'library', label: 'Resume Library', icon: LibraryBig, also: ['import'] },
  { name: 'resumes', label: 'My Resumes', icon: FileText, also: ['builder'] },
  { name: 'tailoring', label: 'Job Tailoring', icon: Target, also: [] },
  { name: 'settings', label: 'Settings', icon: Settings2, also: [] },
] as const;

const Brand = () => (
  <span className="brand-name">
    resume<b>++</b>
  </span>
);
export default function App() {
  return (
    <WorkspaceProvider
      loading={(error) => (
        <div className="launch-screen">
          <Brand />
          {error ? (
            <>
              <p className="form-error" role="alert">{error}</p>
              <button onClick={() => location.reload()}>Try again</button>
            </>
          ) : (
            <Loader2 className="spin" size={20} aria-label="Opening your workspace" />
          )}
        </div>
      )}
    >
      <Shell />
    </WorkspaceProvider>
  );
}

function useTheme(theme: 'system' | 'light' | 'dark') {
  useEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches);
      document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);
}

function Shell() {
  const { workspace, status, error, retry } = useWorkspace();
  const [view, setView] = useState<View>({ name: 'dashboard' });
  // Kept here so an import in progress survives visits to other pages.
  const [importing, setImporting] = useState<ImportState>(emptyImport);
  useTheme(workspace.settings.theme);
  const go: Go = (next) => {
    setView(next);
    document.querySelector('.main-area')?.scrollTo(0, 0);
  };
  const builder = view.name === 'builder' ? workspace.resumes.find((r) => r.id === view.id) : undefined;
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <Brand />
        <nav aria-label="Main">
          {NAV.map(({ name, label, icon: Icon, also }) => {
            const active = view.name === name || (also as readonly string[]).includes(view.name);
            return (
              <button
                key={name}
                className={active ? 'active' : ''}
                aria-current={active ? 'page' : undefined}
                title={label}
                onClick={() => go({ name })}
              >
                <Icon size={17} />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
        <p className={`save-status ${status}`} role="status">
          {status === 'saving' ? <Loader2 size={13} className="spin" /> : status === 'failed' ? <AlertTriangle size={13} /> : <Check size={13} />}
          <span>{status === 'saving' ? 'Saving…' : status === 'failed' ? 'Not saved' : 'All changes saved'}</span>
        </p>
      </aside>
      <main className="main-area">
        {status === 'failed' && (
          <Notice tone="error">
            <strong>Your latest changes are not saved.</strong> {error}. Closing resume++ now discards them.{' '}
            <button className="link" onClick={retry}>Try again</button>
          </Notice>
        )}
        {view.name === 'dashboard' && <Dashboard go={go} />}
        {view.name === 'library' && <LibraryView go={go} />}
        {view.name === 'import' && <ImportView go={go} state={importing} setState={setImporting} />}
        {view.name === 'builder' && builder && <Builder key={builder.id} resume={builder} go={go} />}
        {(view.name === 'resumes' || (view.name === 'builder' && !builder)) && <Resumes go={go} />}
        {view.name === 'tailoring' && <Tailoring key={view.id ?? 'list'} id={view.id} go={go} />}
        {view.name === 'settings' && <Settings />}
      </main>
    </div>
  );
}
