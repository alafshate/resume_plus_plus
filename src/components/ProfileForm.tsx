import type { ReactNode } from 'react';
import type { Profile } from '../lib/types';
import { AutoTextarea, ListInput } from './EntryForm';

const FIELDS: { field: 'fullName' | 'headline' | 'email' | 'phone' | 'location'; label: string; max: number; placeholder?: string }[] = [
  { field: 'fullName', label: 'Full name', max: 200 },
  { field: 'headline', label: 'Headline', max: 200, placeholder: 'Software engineer' },
  { field: 'email', label: 'Email', max: 254 },
  { field: 'phone', label: 'Phone', max: 60 },
  { field: 'location', label: 'Location', max: 200, placeholder: 'City, State' },
];

/** Contact details and summary, for the library or as edits to one resume. */
export default function ProfileForm({
  value,
  onChange,
  note,
}: {
  value: Profile;
  onChange: (value: Profile) => void;
  /** Extra content under a field, such as a reset button. */
  note?: (field: keyof Profile) => ReactNode;
}) {
  return (
    <div className="entry-form">
      <div className="field-grid">
        {FIELDS.map(({ field, label, max, placeholder }) => (
          <div key={field}>
            <label>
              {label}
              <input
                value={value[field]}
                maxLength={max}
                placeholder={placeholder}
                onChange={(e) => onChange({ ...value, [field]: e.target.value })}
              />
            </label>
            {note?.(field)}
          </div>
        ))}
      </div>
      <ListInput
        label="Links, separated by commas"
        placeholder="linkedin.com/in/you, github.com/you"
        value={value.links}
        maxItems={12}
        maxLength={500}
        onChange={(links) => onChange({ ...value, links })}
      />
      {note?.('links')}
      <div className="field">
        <span aria-hidden="true">Summary (optional)</span>
        <AutoTextarea
          label="Summary (optional)"
          value={value.summary}
          maxLength={3000}
          onChange={(summary) => onChange({ ...value, summary })}
        />
      </div>
      {note?.('summary')}
    </div>
  );
}
