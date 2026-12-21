import { Check } from 'lucide-react';
import type { Settings as SettingsType } from '../lib/types';
import type { ServiceInfo } from '../services/contracts';
import { useWorkspace } from '../lib/workspace';
import { plannedAi, services } from '../services/registry';
import { PageHeader, Unavailable } from '../components/common';
import StyleControls from '../components/StyleControls';

const THEMES: { value: SettingsType['theme']; label: string }[] = [
  { value: 'system', label: 'Match Windows' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const Service = ({ info }: { info: ServiceInfo }) => (
  <li>
    <span>
      <strong>{info.name}</strong>
      <small>{info.description}</small>
    </span>
    {info.available ? <span className="badge success"><Check size={11} /> On</span> : <Unavailable service={info} />}
  </li>
);

export default function Settings() {
  const { workspace, dataDirectory, update } = useWorkspace();
  const { settings } = workspace;
  const set = (changes: Partial<SettingsType>) =>
    update((w) => ({ ...w, settings: { ...w.settings, ...changes } }));
  return (
    <div className="page narrow">
      <PageHeader title="Settings" />
      <section className="card">
        <h2>Appearance</h2>
        <div className="segmented" role="group" aria-label="Theme">
          {THEMES.map(({ value, label }) => (
            <button key={value} aria-pressed={settings.theme === value} onClick={() => set({ theme: value })}>{label}</button>
          ))}
        </div>
      </section>
      <section className="card">
        <h2>Design for new resumes</h2>
        <p className="field-help">Existing resumes keep their own design.</p>
        <StyleControls value={settings.defaultStyle} onChange={(defaultStyle) => set({ defaultStyle })} />
      </section>
      <section className="card">
        <h2>Matching and extraction</h2>
        <p className="field-help">These work now, on this computer, without AI.</p>
        <ul className="service-list">
          {[services.ranker, services.selector, services.extractor].map(({ info }) => <Service key={info.name} info={info} />)}
        </ul>
        <h3>Planned AI services</h3>
        <ul className="service-list">
          {plannedAi.map((info) => <Service key={info.name} info={info} />)}
        </ul>
      </section>
      <section className="card">
        <h2>Your data</h2>
        <p>Your library and resumes are stored only on this computer, in:</p>
        <p><code>{dataDirectory}</code></p>
        <p className="field-help">
          The backups folder there holds copies made before imports, deletions, and library overwrites. To restore one,
          close resume++ and replace workspace.json with it.
        </p>
      </section>
    </div>
  );
}
