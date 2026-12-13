// Customizable dashboard used by every role.
// Each widget can be collapsed/expanded at any time. In "Customize" mode users can
// drag to reorder, change width (1/3, 2/3, full), resize height, hide and restore
// widgets. The layout is saved per user and role in localStorage.
import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, GripVertical, EyeOff, Eye, LayoutGrid, RotateCcw, Check, ArrowUp, ArrowDown, Columns2, Square, RectangleHorizontal } from 'lucide-react';
import { cx } from './ui';

export type Widget = {
  id: string;
  title: React.ReactNode;
  /** Default width in thirds of the row: 1, 2 or 3 (full). */
  span?: 1 | 2 | 3;
  actions?: React.ReactNode;
  /** Render without card padding (e.g. a row of stat tiles). */
  bare?: boolean;
  render: () => React.ReactNode;
};

type Layout = { order: string[]; span: Record<string, number>; collapsed: Record<string, boolean>; hidden: string[]; height: Record<string, number> };

const SPAN_CLASS: Record<number, string> = { 1: 'lg:col-span-2', 2: 'lg:col-span-4', 3: 'lg:col-span-6' };
const empty = (): Layout => ({ order: [], span: {}, collapsed: {}, hidden: [], height: {} });

const load = (key: string): Layout => {
  try { return { ...empty(), ...JSON.parse(localStorage.getItem(`tila:dash:${key}`) || '{}') }; } catch { return empty(); }
};

export const DashboardGrid: React.FC<{ storageKey: string; widgets: Widget[] }> = ({ storageKey, widgets }) => {
  const [layout, setLayout] = useState<Layout>(() => load(storageKey));
  const [editing, setEditing] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);

  useEffect(() => { setLayout(load(storageKey)); }, [storageKey]);
  useEffect(() => { localStorage.setItem(`tila:dash:${storageKey}`, JSON.stringify(layout)); }, [storageKey, layout]);

  const byId = new Map<string, Widget>(widgets.map((w) => [w.id, w]));
  // Saved order first (dropping widgets that no longer exist), then any new widgets.
  const ordered = [...layout.order.filter((id) => byId.has(id)), ...widgets.map((w) => w.id).filter((id) => !layout.order.includes(id))];
  const visible = ordered.filter((id) => !layout.hidden.includes(id));
  const hidden = ordered.filter((id) => layout.hidden.includes(id));

  const update = (patch: Partial<Layout>) => setLayout((l) => ({ ...l, ...patch }));
  const spanOf = (id: string) => layout.span[id] || byId.get(id)?.span || 3;

  const move = (id: string, delta: number) => {
    const list = [...ordered];
    const i = list.indexOf(id);
    const j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    update({ order: list });
  };

  const drop = (targetId: string) => {
    if (!dragId || dragId === targetId) return;
    const list = ordered.filter((id) => id !== dragId);
    list.splice(list.indexOf(targetId), 0, dragId);
    update({ order: list });
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-end gap-2 mb-3">
        {editing && <span className="text-[11px] text-zinc-500 mr-auto hidden sm:inline">Drag cards by the handle to reorder. Use the width buttons, or drag a card's bottom-right corner to change its height.</span>}
        {editing && (
          <button onClick={() => setLayout(empty())} className="flex items-center gap-1 text-[11px] text-zinc-400 hover:text-white px-2 py-1 rounded-lg hover:bg-zinc-900">
            <RotateCcw className="w-3.5 h-3.5" />Reset layout
          </button>
        )}
        <button onClick={() => setEditing(!editing)}
          className={cx('flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg border', editing ? 'bg-violet-600 border-violet-500 text-white' : 'border-zinc-800 text-zinc-400 hover:text-white hover:border-zinc-600')}>
          {editing ? <><Check className="w-3.5 h-3.5" />Done</> : <><LayoutGrid className="w-3.5 h-3.5" />Customize</>}
        </button>
      </div>

      {editing && hidden.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 mb-3 text-xs">
          <span className="text-zinc-500">Hidden:</span>
          {hidden.map((id) => (
            <button key={id} onClick={() => update({ hidden: layout.hidden.filter((h) => h !== id) })}
              className="flex items-center gap-1 px-2 py-1 rounded-md border border-dashed border-zinc-700 text-zinc-400 hover:text-white hover:border-violet-500">
              <Eye className="w-3 h-3" />{byId.get(id)?.title}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-6 gap-4 items-start">
        {visible.map((id) => {
          const w = byId.get(id)!;
          const collapsed = Boolean(layout.collapsed[id]);
          const height = layout.height[id];
          return (
            <section key={id}
              className={cx(SPAN_CLASS[spanOf(id)], 'bg-zinc-950 border rounded-xl min-w-0 transition-colors',
                overId === id && dragId && dragId !== id ? 'border-violet-500' : 'border-zinc-800', dragId === id && 'opacity-50')}
              onDragOver={(e) => { if (dragId) { e.preventDefault(); setOverId(id); } }}
              onDragLeave={() => setOverId((o) => (o === id ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(id); setDragId(null); setOverId(null); }}>
              <header className={cx('flex items-center gap-2 px-3 py-2.5', !collapsed && 'border-b border-zinc-800/80')}>
                {editing && (
                  <span draggable onDragStart={(e) => { setDragId(id); e.dataTransfer.effectAllowed = 'move'; }} onDragEnd={() => { setDragId(null); setOverId(null); }}
                    className="cursor-grab active:cursor-grabbing text-zinc-600 hover:text-white" title="Drag to reorder">
                    <GripVertical className="w-4 h-4" />
                  </span>
                )}
                <button onClick={() => update({ collapsed: { ...layout.collapsed, [id]: !collapsed } })}
                  className="flex items-center gap-1.5 text-sm font-bold text-white min-w-0 text-left" title={collapsed ? 'Expand' : 'Collapse'}>
                  {collapsed ? <ChevronRight className="w-4 h-4 text-zinc-500 flex-shrink-0" /> : <ChevronDown className="w-4 h-4 text-zinc-500 flex-shrink-0" />}
                  <span className="truncate">{w.title}</span>
                </button>
                <div className="flex-1" />
                {!editing && !collapsed && w.actions}
                {editing && (
                  <div className="flex items-center gap-0.5">
                    {([1, 2, 3] as const).map((s) => {
                      const Icon = s === 1 ? Square : s === 2 ? Columns2 : RectangleHorizontal;
                      return (
                        <button key={s} onClick={() => update({ span: { ...layout.span, [id]: s } })} title={['', 'One third', 'Two thirds', 'Full width'][s]}
                          className={cx('p-1 rounded', spanOf(id) === s ? 'bg-violet-600/30 text-white' : 'text-zinc-500 hover:text-white')}>
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      );
                    })}
                    <button onClick={() => move(id, -1)} title="Move earlier" className="p-1 text-zinc-500 hover:text-white"><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button onClick={() => move(id, 1)} title="Move later" className="p-1 text-zinc-500 hover:text-white"><ArrowDown className="w-3.5 h-3.5" /></button>
                    {height && <button onClick={() => { const h = { ...layout.height }; delete h[id]; update({ height: h }); }} title="Auto height" className="px-1 text-[10px] text-zinc-500 hover:text-white">auto</button>}
                    <button onClick={() => update({ hidden: [...layout.hidden, id] })} title="Hide" className="p-1 text-zinc-500 hover:text-red-400"><EyeOff className="w-3.5 h-3.5" /></button>
                  </div>
                )}
              </header>
              {!collapsed && (
                <ResizableBody
                  height={height}
                  resizable={editing || Boolean(height)}
                  onResize={(h) => update({ height: { ...layout.height, [id]: h } })}
                  className={w.bare ? 'p-3' : 'p-4'}>
                  {w.render()}
                </ResizableBody>
              )}
            </section>
          );
        })}
      </div>
      {visible.length === 0 && <div className="text-center text-sm text-zinc-500 py-10">All widgets are hidden. Use Customize to bring them back.</div>}
    </div>
  );
};

// Body whose height the user can drag (CSS resize). Height is saved when the drag ends.
const ResizableBody: React.FC<{ height?: number; resizable: boolean; onResize: (h: number) => void; className?: string; children: React.ReactNode }> = ({ height, resizable, onResize, className, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const startH = useRef(0);
  return (
    <div ref={ref}
      className={cx(className, 'overflow-auto', resizable && 'lg:resize-y')}
      style={{ height: height ? `${height}px` : undefined, minHeight: resizable ? 80 : undefined }}
      onMouseDown={() => { startH.current = ref.current?.offsetHeight || 0; }}
      onMouseUp={() => {
        const el = ref.current;
        if (!el || !resizable) return;
        const h = el.offsetHeight;
        if (el.style.height && Math.abs(h - startH.current) > 4) onResize(h);
      }}>
      {children}
    </div>
  );
};

// Shows the first `initial` items with a "Show all" toggle, so long lists grow gracefully.
export function ShowMore<T>({ items, initial = 5, render, empty }: { items: T[]; initial?: number; render: (item: T, i: number) => React.ReactNode; empty?: React.ReactNode }) {
  const [all, setAll] = useState(false);
  if (!items.length) return <>{empty}</>;
  const shown = all ? items : items.slice(0, initial);
  return (
    <>
      {shown.map(render)}
      {items.length > initial && (
        <button onClick={() => setAll(!all)} className="w-full text-center text-[11px] text-violet-400 hover:text-violet-300 pt-2">
          {all ? 'Show less' : `Show all ${items.length}`}
        </button>
      )}
    </>
  );
}

// Responsive tile grid: as many columns as fit, so it adapts to the card width.
export const AutoGrid: React.FC<{ min?: number; children: React.ReactNode; className?: string }> = ({ min = 170, children, className }) => (
  <div className={cx('grid gap-2', className)} style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(${min}px, 100%), 1fr))` }}>{children}</div>
);
