import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import type { Library, Resume, Workspace } from './types';

type Change = (workspace: Workspace) => Workspace;
export type SaveStatus = 'saved' | 'saving' | 'failed';
interface Context {
  workspace: Workspace;
  dataDirectory: string;
  status: SaveStatus;
  error: string;
  /** Applies a change now and saves it shortly after. For typing and toggles. */
  update: (change: Change) => void;
  /** Saves first, then applies. Rejects and changes nothing when saving fails. */
  commit: (change: Change, options?: { backup?: boolean }) => Promise<void>;
  updateLibrary: (change: (library: Library) => Library) => void;
  updateResume: (id: string, change: (resume: Resume) => Resume) => void;
  retry: () => void;
}
const WorkspaceContext = createContext<Context | null>(null);
export function useWorkspace(): Context {
  const value = useContext(WorkspaceContext);
  if (!value) throw new Error('useWorkspace needs a WorkspaceProvider');
  return value;
}

const SAVE_DELAY = 400;
export function WorkspaceProvider({
  children,
  loading,
}: {
  children: ReactNode;
  loading: (error: string) => ReactNode;
}) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [dataDirectory, setDataDirectory] = useState('');
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [error, setError] = useState('');
  const latest = useRef<Workspace | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const warned = useRef(false);
  // Saves run one at a time so an older version can never replace a newer one.
  const queue = useRef<Promise<void>>(Promise.resolve());

  const apply = useCallback((next: Workspace) => {
    latest.current = next;
    setWorkspace(next);
  }, []);
  const enqueue = useCallback((work: () => Promise<void>) => {
    const run = queue.current.then(work);
    queue.current = run.catch(() => {});
    return run;
  }, []);
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    return enqueue(async () => {
      if (!dirty.current) return;
      dirty.current = false;
      setStatus('saving');
      try {
        await invoke('save_workspace', { workspace: latest.current, backup: false });
        warned.current = false;
        setError('');
        setStatus(dirty.current ? 'saving' : 'saved');
      } catch (e) {
        dirty.current = true;
        setError(String(e));
        setStatus('failed');
        throw e;
      }
    });
  }, [enqueue]);

  useEffect(() => {
    let disposed = false;
    invoke<{ workspace: Workspace; dataDirectory: string }>('load_workspace')
      .then((loaded) => {
        if (disposed) return;
        setDataDirectory(loaded.dataDirectory);
        apply(loaded.workspace);
      })
      .catch((e) => !disposed && setError(String(e)));
    // Finish a pending save before the window closes. If it fails, stay open once
    // so the user sees why; closing again leaves without those changes.
    const closing = getCurrentWindow().onCloseRequested(async (event) => {
      await flush().catch(() => {
        if (!warned.current) event.preventDefault();
        warned.current = true;
      });
    });
    return () => {
      disposed = true;
      clearTimeout(timer.current);
      void closing.then((stop) => stop());
    };
  }, [apply, flush]);

  const actions = useMemo(() => {
    const update = (change: Change) => {
      const next = change(latest.current!);
      if (next === latest.current) return;
      apply(next);
      dirty.current = true;
      setStatus('saving');
      clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush().catch(() => {}), SAVE_DELAY);
    };
    return {
      update,
      commit: async (change: Change, { backup = false } = {}) => {
        clearTimeout(timer.current);
        await enqueue(async () => {
          const next = change(latest.current!);
          await invoke('save_workspace', { workspace: next, backup });
          dirty.current = false;
          setError('');
          setStatus('saved');
          apply(next);
        });
      },
      updateLibrary: (change: (library: Library) => Library) =>
        update((w) => ({ ...w, library: change(w.library) })),
      updateResume: (id: string, change: (resume: Resume) => Resume) =>
        update((w) => ({
          ...w,
          resumes: w.resumes.map((r) => (r.id === id ? { ...change(r), updatedAt: Date.now() } : r)),
        })),
      retry: () => void flush().catch(() => {}),
    };
  }, [apply, enqueue, flush]);

  const value = useMemo(
    () => (workspace ? { workspace, dataDirectory, status, error, ...actions } : null),
    [workspace, dataDirectory, status, error, actions],
  );
  if (!value) return loading(error);
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
