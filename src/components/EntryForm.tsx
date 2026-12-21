import { useEffect, useRef, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Fields, SectionKind } from '../lib/types';
import { KINDS, LIMITS, splitList } from '../lib/sections';
import { move } from '../lib/resume';
import Sortable from './Sortable';

/** Edits an entry's content. The parent decides when and where it is saved. */
export default function EntryForm({
  kind,
  value,
  onChange,
}: {
  kind: SectionKind;
  value: Fields;
  onChange: (value: Fields) => void;
}) {
  const spec = KINDS[kind];
  // Content that this kind of entry normally hides still needs to be editable.
  const extra = (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).filter(
    (field) => value[field] && !spec.fields.some((f) => f.field === field),
  );
  const fields = [...spec.fields, ...extra.map((field) => ({ field, label: EXTRA[field], placeholder: undefined }))];
  return (
    <div className="entry-form">
      <div className="field-grid">
        {fields.map(({ field, label, placeholder }) => (
          <label key={field} className={['title', 'details', 'url'].includes(field) ? 'span-2' : ''}>
            {label}
            <input
              value={value[field]}
              placeholder={placeholder}
              required={field === 'title'}
              aria-invalid={field === 'title' && !value.title.trim()}
              maxLength={LIMITS[field]}
              autoComplete="off"
              onChange={(e) => onChange({ ...value, [field]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {!value.title.trim() && <p className="field-error">{spec.fields[0].label} is required.</p>}
      {(spec.bullets || value.bullets.length > 0) && (
        <Bullets value={value.bullets} onChange={(bullets) => onChange({ ...value, bullets })} />
      )}
      {(spec.skills || value.skills.length > 0) && (
        <ListInput
          label="Skills, separated by commas"
          placeholder="Rust, TypeScript, Python"
          value={value.skills}
          maxItems={200}
          maxLength={120}
          onChange={(skills) => onChange({ ...value, skills })}
        />
      )}
    </div>
  );
}
const EXTRA: Record<keyof typeof LIMITS, string> = {
  title: 'Title',
  organization: 'Organization',
  location: 'Location',
  startDate: 'Start date',
  endDate: 'End date',
  url: 'Link',
  details: 'Details',
};

function Bullets({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const root = useRef<HTMLDivElement>(null);
  const focus = (index: number) =>
    requestAnimationFrame(() => root.current?.querySelectorAll('textarea')[index]?.focus());
  const insert = (index: number, lines: string[]) => {
    onChange([...value.slice(0, index), ...lines, ...value.slice(index)].slice(0, 60));
    focus(index + lines.length - 1);
  };
  const items = value.map((text, index) => ({ text, id: String(index) }));
  return (
    <fieldset className="bullets">
      <legend>Bullet points</legend>
      <div ref={root}>
        <Sortable
          items={items}
          idOf={(item) => item.id}
          nameOf={(item) => `bullet ${+item.id + 1}`}
          onMove={(id, target) => onChange(move(value, +id, +target))}
        >
          {(item, handle, index) => (
            <div className="bullet-row">
              {handle}
              <AutoTextarea
                value={item.text}
                label={`Bullet ${index + 1}`}
                onChange={(text) => onChange(value.map((old, i) => (i === index ? text : old)))}
                onEnter={() => insert(index + 1, [''])}
                onPasteLines={(lines) => {
                  onChange([...value.slice(0, index), ...(item.text ? [item.text] : []), ...lines, ...value.slice(index + 1)].slice(0, 60));
                }}
              />
              <button
                type="button"
                className="icon-button"
                aria-label={`Delete bullet ${index + 1}`}
                onClick={() => {
                  onChange(value.filter((_, i) => i !== index));
                  focus(Math.max(0, index - 1));
                }}
              >
                <Trash2 size={14} />
              </button>
            </div>
          )}
        </Sortable>
      </div>
      <button type="button" className="subtle" disabled={value.length >= 60} onClick={() => insert(value.length, [''])}>
        <Plus size={14} /> Add bullet
      </button>
    </fieldset>
  );
}

export function AutoTextarea({
  value,
  label,
  onChange,
  onEnter,
  onPasteLines,
  maxLength = 2000,
}: {
  value: string;
  label: string;
  onChange: (value: string) => void;
  onEnter?: () => void;
  onPasteLines?: (lines: string[]) => void;
  maxLength?: number;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const area = ref.current!;
    const fit = () => {
      area.style.height = 'auto';
      area.style.height = `${area.scrollHeight + 2}px`;
    };
    fit();
    const observer = new ResizeObserver(([entry]) => {
      // Refit when the width changes, not in response to the new height.
      const width = String(Math.round(entry.contentRect.width));
      if (area.dataset.width !== width) {
        area.dataset.width = width;
        fit();
      }
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [value]);
  return (
    <textarea
      ref={ref}
      rows={1}
      aria-label={label}
      value={value}
      maxLength={maxLength}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !onEnter || e.nativeEvent.isComposing) return;
        e.preventDefault();
        onEnter();
      }}
      onPaste={(e) => {
        const lines = e.clipboardData
          .getData('text')
          .split(/\r?\n/)
          .map((line) => line.replace(/^\s*[•●▪◦‣*–-]\s+/, '').trim().slice(0, maxLength))
          .filter(Boolean);
        if (!onPasteLines || lines.length < 2) return;
        e.preventDefault();
        onPasteLines(lines);
      }}
    />
  );
}

/** Comma-separated values. Keeps what is being typed until the list changes. */
export function ListInput({
  label,
  placeholder,
  value,
  maxItems,
  maxLength,
  onChange,
}: {
  label: string;
  placeholder?: string;
  value: string[];
  maxItems: number;
  maxLength: number;
  onChange: (value: string[]) => void;
}) {
  const parse = (text: string) =>
    splitList(text)
      .map((item) => item.slice(0, maxLength))
      .slice(0, maxItems);
  const joined = value.join(', ');
  const [text, setText] = useState(joined);
  if (text !== joined && parse(text).join('\n') !== value.join('\n')) setText(joined);
  return (
    <label>
      {label}
      <textarea
        rows={2}
        value={text}
        placeholder={placeholder}
        onChange={(e) => {
          setText(e.target.value);
          onChange(parse(e.target.value));
        }}
        onBlur={() => setText(joined)}
      />
    </label>
  );
}
