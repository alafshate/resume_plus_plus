import { useId, useRef, useState, type ReactNode } from 'react';
import { GripVertical } from 'lucide-react';

// The list being dragged from, so nested lists ignore each other's items.
let dragging: { list: string; id: string } | null = null;

/** A vertical list reordered by dragging a handle, or with the arrow keys on it. */
export default function Sortable<T>({
  items,
  idOf,
  nameOf,
  onMove,
  children,
  className = '',
}: {
  items: T[];
  idOf: (item: T) => string;
  /** Used in the handle's accessible name. */
  nameOf: (item: T) => string;
  onMove: (id: string, targetId: string) => void;
  children: (item: T, handle: ReactNode, index: number) => ReactNode;
  className?: string;
}) {
  const list = useId();
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const ids = items.map(idOf);
  const from = active === null ? -1 : ids.indexOf(active);
  const stop = () => {
    dragging = null;
    setActive(null);
    setOver(null);
  };
  return (
    <div className={className} ref={root}>
      {items.map((item, index) => {
        const id = ids[index];
        const handle = (
          <button
            type="button"
            className="drag-handle"
            draggable
            data-handle={id}
            aria-label={`Reorder ${nameOf(item)}`}
            title="Drag to reorder, or use the arrow keys"
            aria-keyshortcuts="ArrowUp ArrowDown Home End"
            disabled={items.length < 2}
            onDragStart={(e) => {
              e.stopPropagation();
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('application/x-resume-item', id);
              const row = e.currentTarget.closest<HTMLElement>('.sortable-row');
              if (row) e.dataTransfer.setDragImage(row, 16, 16);
              dragging = { list, id };
              setActive(id);
            }}
            onDragEnd={stop}
            onKeyDown={(e) => {
              const to = { ArrowUp: index - 1, ArrowDown: index + 1, Home: 0, End: items.length - 1 }[e.key];
              if (to === undefined) return;
              e.preventDefault();
              e.stopPropagation();
              if (!ids[to] || to === index) return;
              onMove(id, ids[to]);
              // Moving the row in the document drops focus from its handle.
              requestAnimationFrame(() =>
                root.current?.querySelector<HTMLElement>(`[data-handle="${CSS.escape(id)}"]`)?.focus(),
              );
            }}
          >
            <GripVertical size={14} aria-hidden="true" />
          </button>
        );
        const marker = over === id && from >= 0 && from !== index ? (from < index ? 'drop-after' : 'drop-before') : '';
        return (
          <div
            key={id}
            className={`sortable-row ${active === id ? 'is-dragging' : ''} ${marker}`}
            onDragOver={(e) => {
              if (dragging?.list !== list) return;
              e.preventDefault();
              e.stopPropagation();
              e.dataTransfer.dropEffect = 'move';
              if (over !== id) setOver(id);
            }}
            onDrop={(e) => {
              if (dragging?.list !== list) return;
              e.preventDefault();
              e.stopPropagation();
              if (dragging.id !== id) onMove(dragging.id, id);
              stop();
            }}
          >
            {children(item, handle, index)}
          </div>
        );
      })}
    </div>
  );
}
