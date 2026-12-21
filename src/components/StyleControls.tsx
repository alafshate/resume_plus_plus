import { useEffect, useState } from 'react';
import { FONTS, type Margins, type Style } from '../lib/types';

type NumberField = 'fontSize' | 'nameSize' | 'headingSize' | 'lineHeight' | 'sectionSpacing' | 'entrySpacing' | 'bulletSpacing';
// Limits match src-tauri/src/model.rs.
const TYPE: { field: NumberField; label: string; min: number; max: number; step: number; unit: string }[] = [
  { field: 'fontSize', label: 'Text size', min: 8, max: 14, step: 0.5, unit: 'pt' },
  { field: 'nameSize', label: 'Name size', min: 12, max: 36, step: 1, unit: 'pt' },
  { field: 'headingSize', label: 'Heading size', min: 8, max: 20, step: 0.5, unit: 'pt' },
];
const SPACING: typeof TYPE = [
  { field: 'lineHeight', label: 'Line height', min: 1, max: 2, step: 0.05, unit: '×' },
  { field: 'sectionSpacing', label: 'Between sections', min: 0, max: 30, step: 1, unit: 'pt' },
  { field: 'entrySpacing', label: 'Between entries', min: 0, max: 24, step: 1, unit: 'pt' },
  { field: 'bulletSpacing', label: 'Between bullets', min: 0, max: 12, step: 0.5, unit: 'pt' },
];

function Slider({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  return (
    <div className="slider">
      <span>{label}</span>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(+e.target.value)}
      />
      <span className="slider-value">
        <input
          inputMode="decimal"
          aria-label={`${label} in ${unit === '×' ? 'multiples' : unit === 'in' ? 'inches' : 'points'}`}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            const number = Number(e.target.value);
            if (e.target.value.trim() && number >= min && number <= max) onChange(number);
          }}
          onBlur={() => {
            const number = Number(text);
            const clamped = text.trim() && Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : value;
            setText(String(clamped));
            if (clamped !== value) onChange(clamped);
          }}
        />
        {unit}
      </span>
    </div>
  );
}

export default function StyleControls({ value, onChange }: { value: Style; onChange: (value: Style) => void }) {
  const set = <K extends keyof Style>(key: K, next: Style[K]) => onChange({ ...value, [key]: next });
  return (
    <div className="style-controls">
      <fieldset>
        <legend>Page</legend>
        <div className="field-grid">
          <label>
            Size
            <select value={value.pageSize} onChange={(e) => set('pageSize', e.target.value as Style['pageSize'])}>
              <option value="letter">Letter (8.5 × 11 in)</option>
              <option value="a4">A4 (210 × 297 mm)</option>
            </select>
          </label>
          <label>
            Page limit
            <select value={value.pageLimit} onChange={(e) => set('pageLimit', +e.target.value)}>
              {Array.from({ length: 10 }, (_, i) => (
                <option key={i} value={i + 1}>{i + 1}</option>
              ))}
            </select>
          </label>
        </div>
        {(['top', 'bottom', 'left', 'right'] as (keyof Margins)[]).map((side) => (
          <Slider
            key={side}
            label={`${side[0].toUpperCase()}${side.slice(1)} margin`}
            min={0.25}
            max={2}
            step={0.05}
            unit="in"
            value={value.margins[side]}
            onChange={(margin) => set('margins', { ...value.margins, [side]: margin })}
          />
        ))}
      </fieldset>
      <fieldset>
        <legend>Typography</legend>
        <div className="field-grid">
          <label>
            Font
            <select value={value.fontFamily} onChange={(e) => set('fontFamily', e.target.value as Style['fontFamily'])}>
              {FONTS.map((font) => <option key={font}>{font}</option>)}
            </select>
          </label>
          <label>
            Accent color
            <input type="color" value={value.accentColor} onChange={(e) => set('accentColor', e.target.value)} />
          </label>
        </div>
        {TYPE.map(({ field, ...slider }) => (
          <Slider key={field} {...slider} value={value[field]} onChange={(next) => set(field, next)} />
        ))}
      </fieldset>
      <fieldset>
        <legend>Spacing</legend>
        {SPACING.map(({ field, ...slider }) => (
          <Slider key={field} {...slider} value={value[field]} onChange={(next) => set(field, next)} />
        ))}
      </fieldset>
      <fieldset>
        <legend>Details</legend>
        <div className="field-grid">
          <label>
            Name and contact
            <select value={value.headerAlign} onChange={(e) => set('headerAlign', e.target.value as Style['headerAlign'])}>
              <option value="center">Centered</option>
              <option value="left">Left-aligned</option>
            </select>
          </label>
          <label>
            Dates
            <select value={value.dateFormat} onChange={(e) => set('dateFormat', e.target.value as Style['dateFormat'])}>
              <option value="short">Jan 2024</option>
              <option value="long">January 2024</option>
              <option value="numeric">01/2024</option>
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={value.headingCaps} onChange={(e) => set('headingCaps', e.target.checked)} /> Capitalize section headings
        </label>
        <label className="check">
          <input type="checkbox" checked={value.headingRule} onChange={(e) => set('headingRule', e.target.checked)} /> Line under section headings
        </label>
      </fieldset>
    </div>
  );
}
