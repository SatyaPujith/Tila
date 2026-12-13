// Small shared UI kit for the role workspaces. Matches the existing dark zinc/violet style.
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Loader2, ChevronDown, ChevronLeft, ChevronRight, Check, ImagePlus, CalendarDays, Clock3, Monitor } from 'lucide-react';
import { dataCache } from '../../services/dataCache';
import { resolveMediaUrl, uploadImage, IMAGE_TYPES } from '../../services/media';

export type Notify = (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

export const Btn: React.FC<React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'outline' | 'ghost' | 'danger' | 'success'; size?: 'sm' | 'md'; loading?: boolean }> = ({
  variant = 'primary', size = 'md', loading, className, children, disabled, ...rest
}) => {
  const v = {
    primary: 'bg-violet-600 hover:bg-violet-500 text-white',
    outline: 'bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600',
    ghost: 'text-zinc-400 hover:text-white hover:bg-zinc-900',
    danger: 'bg-red-600/90 hover:bg-red-500 text-white',
    success: 'bg-emerald-600 hover:bg-emerald-500 text-white'
  }[variant];
  const s = size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3.5 py-2 text-xs';
  return (
    <button {...rest} disabled={disabled || loading}
      className={cx('inline-flex items-center justify-center gap-1.5 rounded-lg font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed', v, s, className)}>
      {loading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
      {children}
    </button>
  );
};

export const Field: React.FC<{ label?: string; hint?: string; children: React.ReactNode; className?: string }> = ({ label, hint, children, className }) => {
  // A RichTextArea has its own toolbar buttons; wrapping it in <label> would make the
  // label point at the first toolbar button instead of the text box.
  const Wrap = React.isValidElement(children) && (children.type === RichTextArea || children.type === DateTimeInput) ? 'div' : 'label';
  return (
    <Wrap className={cx('block', className)}>
      {label && <span className="block text-[11px] font-semibold text-zinc-400 mb-1">{label}</span>}
      {children}
      {hint && <span className="block text-[10px] text-zinc-600 mt-1">{hint}</span>}
    </Wrap>
  );
};

const inputClass = 'w-full bg-zinc-900/60 border border-zinc-800 rounded-lg px-3 py-2 text-sm text-white placeholder-zinc-600 focus:outline-none focus:border-violet-500';

export const TextInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({ className, ...rest }) => (
  <input {...rest} className={cx(inputClass, className)} />
);

export const TextArea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({ className, ...rest }) => (
  <textarea {...rest} className={cx(inputClass, 'font-mono text-xs', className)} />
);

// ---------- RichTextArea (Markdown text with inline images) ----------
// Paste a screenshot, drop an image file, or click "Image": it is uploaded and placed
// at the cursor as ![image](/api/media/...). "Preview" shows what students will see.
let uploadSeq = 0;

export const RichTextArea: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  rows?: number;
  mono?: boolean;
  className?: string;
}> = ({ value, onChange, placeholder, rows = 4, mono, className }) => {
  const ref = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const valueRef = useRef(value);
  const onChangeRef = useRef(onChange);
  valueRef.current = value;
  onChangeRef.current = onChange;
  const [preview, setPreview] = useState(false);
  const [error, setError] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const pending = useRef(0);
  const [busy, setBusy] = useState(0);

  // Grow with the content so long statements don't need an inner scrollbar.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(Math.max(el.scrollHeight, rows * 20 + 18), 640)}px`;
  }, [value, preview, rows]);

  const insertImages = async (files: File[]) => {
    const images = files.filter((f) => IMAGE_TYPES.includes(f.type));
    if (!images.length) { setError('Only PNG, JPEG, GIF and WebP images can be added.'); return; }
    setError('');
    const el = ref.current;
    const cur = valueRef.current || '';
    const start = el && !preview ? el.selectionStart : cur.length;
    const end = el && !preview ? el.selectionEnd : cur.length;
    // Each image goes on its own line, right where the cursor is.
    const tokens = images.map(() => `![Uploading image ${++uploadSeq}...]()`);
    const before = cur.slice(0, start);
    const after = cur.slice(end);
    const insert = (before && !before.endsWith('\n') ? '\n' : '') + tokens.join('\n') + (after.startsWith('\n') ? '' : '\n');
    onChangeRef.current(before + insert + after);
    const caret = (before + insert).length;
    requestAnimationFrame(() => { if (ref.current) { ref.current.focus(); ref.current.setSelectionRange(caret, caret); } });

    pending.current += images.length;
    setBusy(pending.current);
    await Promise.all(images.map(async (file, idx) => {
      let replacement = '';
      try {
        const url = await uploadImage(file);
        const alt = (file.name || 'image').replace(/\.[a-z0-9]+$/i, '').replace(/[\[\]()]/g, '').slice(0, 60) || 'image';
        replacement = `![${/^image$/i.test(alt) || !file.name ? 'image' : alt}](${url})`;
      } catch (e: any) {
        setError(e?.message || 'Image upload failed');
      }
      const latest = valueRef.current || '';
      // On failure the placeholder (and its line break) is removed again.
      const next = replacement
        ? latest.replace(tokens[idx], replacement)
        : latest.replace(`${tokens[idx]}\n`, '').replace(tokens[idx], '');
      valueRef.current = next;
      onChangeRef.current(next);
      pending.current -= 1;
      setBusy(pending.current);
    }));
  };

  const filesFrom = (list: FileList | null | undefined) => Array.from(list || []).filter((f) => f.type.startsWith('image/'));

  return (
    <div className={cx('rounded-lg border bg-zinc-900/60', dragOver ? 'border-violet-500' : 'border-zinc-800 focus-within:border-violet-500', className)}>
      <div className="flex items-center gap-1 px-1.5 py-1 border-b border-zinc-800/80">
        <button type="button" onClick={(e) => { e.preventDefault(); setPreview(false); }}
          className={cx('px-2 py-0.5 rounded text-[11px] font-semibold', !preview ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-300')}>Write</button>
        <button type="button" onClick={(e) => { e.preventDefault(); setPreview(true); }}
          className={cx('px-2 py-0.5 rounded text-[11px] font-semibold', preview ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-300')}>Preview</button>
        <div className="flex-1" />
        {busy > 0 && <span className="flex items-center gap-1 text-[10px] text-zinc-500"><Loader2 className="w-3 h-3 animate-spin" />Uploading {busy}</span>}
        <button type="button" title="Insert image (or paste / drop one into the box)" onClick={(e) => { e.preventDefault(); fileRef.current?.click(); }}
          className="flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-zinc-400 hover:text-white hover:bg-zinc-800">
          <ImagePlus className="w-3.5 h-3.5" />Image
        </button>
        <input ref={fileRef} type="file" accept={IMAGE_TYPES.join(',')} multiple className="hidden"
          onChange={(e) => { const f = filesFrom(e.target.files); e.target.value = ''; if (f.length) insertImages(f); }} />
      </div>
      {preview ? (
        <div className="px-3 py-2 min-h-[80px]">
          {value?.trim() ? <Markdown text={value} /> : <div className="text-xs text-zinc-600">Nothing to preview</div>}
        </div>
      ) : (
        <textarea ref={ref} value={value} rows={rows} placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onPaste={(e) => {
            const f = filesFrom(e.clipboardData?.files);
            if (f.length) { e.preventDefault(); insertImages(f); }
          }}
          onDragOver={(e) => { if (Array.from(e.dataTransfer.types).includes('Files')) { e.preventDefault(); setDragOver(true); } }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            setDragOver(false);
            const f = filesFrom(e.dataTransfer?.files);
            if (f.length) { e.preventDefault(); insertImages(f); }
          }}
          className={cx('block w-full bg-transparent px-3 py-2 text-white placeholder-zinc-600 focus:outline-none resize-y', mono ? 'font-mono text-xs' : 'text-sm')} />
      )}
      {error && <div className="px-3 pb-1.5 text-[11px] text-red-400">{error}</div>}
    </div>
  );
};

// ---------- Select (custom dropdown matching the dark UI) ----------
// Drop-in replacement for <select>: same <option> children and value/onChange API
// (onChange receives { target: { value } }). The list opens in a portal so it is
// never clipped by cards, modals or the exam screen, flips upward when there is no
// room below, supports keyboard navigation, and shows a search box for long lists.

type OptionItem = { value: string; label: React.ReactNode; text: string; disabled?: boolean };

const collectOptions = (children: React.ReactNode): OptionItem[] => {
  const out: OptionItem[] = [];
  React.Children.toArray(children).forEach((child: any) => {
    if (!child || typeof child !== 'object') return;
    if (child.type === React.Fragment) { out.push(...collectOptions(child.props.children)); return; }
    if (child.type === 'optgroup') { out.push(...collectOptions(child.props.children)); return; }
    if (child.type !== 'option') return;
    const label = child.props.children;
    const text = React.Children.toArray(label).map((x: any) => (typeof x === 'string' || typeof x === 'number' ? String(x) : '')).join('');
    out.push({ value: child.props.value !== undefined ? String(child.props.value) : text, label, text, disabled: child.props.disabled });
  });
  return out;
};

export type SelectProps = Omit<React.HTMLAttributes<HTMLButtonElement>, 'onChange'> & {
  value?: string | number;
  onChange?: (e: { target: { value: string } }) => void;
  disabled?: boolean;
  className?: string;
  children?: React.ReactNode;
  placeholder?: string;
};

export const Select: React.FC<SelectProps> = ({ value, onChange, disabled, className, children, placeholder, ...rest }) => {
  const options = collectOptions(children);
  const current = options.find((o) => o.value === String(value ?? ''));
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [hover, setHover] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; maxHeight: number; up: boolean } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchable = options.length > 8;
  const filtered = query ? options.filter((o) => o.text.toLowerCase().includes(query.toLowerCase())) : options;

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const want = Math.min(320, options.length * 34 + (searchable ? 48 : 8));
    const up = below < Math.min(want, 200) && above > below;
    const width = Math.min(Math.max(r.width, 180), window.innerWidth - 16);
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - width - 8)), top: up ? r.top - 4 : r.bottom + 4, width, maxHeight: Math.max(120, Math.min(320, up ? above : below)), up });
  };

  const openList = () => {
    if (disabled) return;
    place();
    setQuery('');
    setHover(Math.max(0, options.findIndex((o) => o.value === current?.value)));
    setOpen(true);
  };
  const close = () => { setOpen(false); btnRef.current?.focus(); };
  const choose = (o: OptionItem) => {
    if (o.disabled) return;
    if (o.value !== String(value ?? '')) onChange?.({ target: { value: o.value } });
    close();
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (listRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onScroll = (e: Event) => { if (!listRef.current?.contains(e.target as Node)) place(); };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('mousedown', onDown, true); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', place); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(`[data-idx="${hover}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [hover, open]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openList(); }
      return;
    }
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHover((h) => Math.min(filtered.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHover((h) => Math.max(0, h - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (filtered[hover]) choose(filtered[hover]); }
    else if (e.key === 'Tab') setOpen(false);
  };

  return (
    <>
      <button
        type="button"
        ref={btnRef}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onKey}
        aria-haspopup="listbox"
        aria-expanded={open}
        {...rest}
        className={cx(inputClass, 'py-2 flex items-center justify-between gap-2 text-left disabled:opacity-50 disabled:cursor-not-allowed', open && 'border-violet-500', className)}>
        <span className={cx('truncate', !current && 'text-zinc-500')}>{current ? current.label : placeholder || 'Select...'}</span>
        <ChevronDown className={cx('w-3.5 h-3.5 flex-shrink-0 text-zinc-500 transition-transform', open && 'rotate-180')} />
      </button>
      {open && pos && createPortal(
        <div
          ref={listRef}
          role="listbox"
          onKeyDown={onKey}
          className="tila-select-list fixed z-[1000] bg-zinc-950 border border-zinc-700 rounded-xl shadow-2xl shadow-black/70 overflow-hidden flex flex-col"
          style={{ left: Math.min(pos.left, window.innerWidth - pos.width - 8), width: pos.width, maxHeight: pos.maxHeight, ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }) }}>
          {searchable && (
            <div className="p-2 border-b border-zinc-800">
              <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setHover(0); }} onKeyDown={onKey} placeholder="Search..."
                className="w-full bg-zinc-900 border border-zinc-800 rounded-lg px-2.5 py-1.5 text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-violet-500" />
            </div>
          )}
          <div className="overflow-y-auto py-1">
            {filtered.length === 0 && <div className="px-3 py-2 text-xs text-zinc-500">No matches</div>}
            {filtered.map((o, i) => {
              const selected = o.value === String(value ?? '');
              return (
                <button type="button" key={`${o.value}-${i}`} data-idx={i} role="option" aria-selected={selected} disabled={o.disabled}
                  onMouseEnter={() => setHover(i)} onClick={() => choose(o)}
                  className={cx('w-full flex items-center gap-2 px-3 py-2 text-sm text-left transition-colors',
                    o.disabled ? 'text-zinc-600 cursor-not-allowed' : hover === i ? 'bg-violet-600/25 text-white' : 'text-zinc-300',
                    selected && 'font-semibold text-violet-200')}>
                  <span className="w-3.5 flex-shrink-0">{selected && <Check className="w-3.5 h-3.5 text-violet-400" />}</span>
                  <span className="truncate">{o.label}</span>
                </button>
              );
            })}
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

// ---------- DateTimeInput (calendar + time picker matching the dark UI) ----------
// Replaces <input type="datetime-local">, whose browser popup is white and
// unstyled. Same value format: local "YYYY-MM-DDTHH:mm" string, '' when empty.

const pad2 = (n: number) => String(n).padStart(2, '0');
const toValue = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const fromValue = (v?: string | null) => {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
};
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const MINUTES = Array.from({ length: 12 }, (_, i) => i * 5);

const relativeLabel = (d: Date) => {
  const now = new Date();
  const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days === -1) return 'yesterday';
  if (days > 1 && days < 7) return `in ${days} days`;
  if (days < -1 && days > -7) return `${-days} days ago`;
  return '';
};

export const DateTimeInput: React.FC<{
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  /** Earliest selectable moment (local "YYYY-MM-DDTHH:mm" or Date). */
  min?: string | Date | null;
  disabled?: boolean;
  className?: string;
  clearable?: boolean;
}> = ({ value, onChange, placeholder = 'Pick date & time', min, disabled, className, clearable = true }) => {
  const selected = fromValue(value);
  const minDate = min ? (min instanceof Date ? min : fromValue(min)) : null;
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => { const d = selected || new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [pos, setPos] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const hourRef = useRef<HTMLDivElement>(null);
  const minuteRef = useRef<HTMLDivElement>(null);
  const popW = typeof window !== 'undefined' ? Math.min(360, window.innerWidth - 16) : 360;

  // Placed from the popover's real height: below the field if it fits, else above,
  // else pinned inside the window (scrolls) so it is never cut off.
  const place = () => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(360, window.innerWidth - 16);
    const h = popRef.current?.offsetHeight || 440;
    const vh = window.innerHeight;
    const below = vh - r.bottom - 8;
    const above = r.top - 8;
    let top: number;
    if (below >= h + 6) top = r.bottom + 6;
    else if (above >= h + 6) top = r.top - 6 - h;
    else top = Math.max(8, Math.min(vh - h - 8, r.bottom + 6));
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top: Math.max(8, top), maxHeight: vh - 16 });
  };
  React.useLayoutEffect(() => { if (open) place(); }, [open]);
  const openPicker = () => {
    if (disabled) return;
    const d = selected || new Date();
    setView(new Date(d.getFullYear(), d.getMonth(), 1));
    setPos(null);
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current?.contains(e.target as Node) || btnRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btnRef.current?.focus(); } };
    const onScroll = (e: Event) => { if (!popRef.current?.contains(e.target as Node)) place(); };
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', place);
    };
  }, [open]);

  // Keep the chosen hour/minute visible in their columns.
  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => {
      hourRef.current?.querySelector('[data-on="1"]')?.scrollIntoView({ block: 'center' });
      minuteRef.current?.querySelector('[data-on="1"]')?.scrollIntoView({ block: 'center' });
    });
  }, [open, selected?.getHours(), selected?.getMinutes()]);

  const emit = (d: Date) => onChange(toValue(minDate && d < minDate ? minDate : d));
  // Picking a day keeps the chosen time (or 09:00 for a new value).
  const pickDay = (day: Date) => {
    const base = selected || (() => { const n = new Date(day); n.setHours(9, 0, 0, 0); return n; })();
    const d = new Date(day.getFullYear(), day.getMonth(), day.getDate(), base.getHours(), base.getMinutes());
    emit(d);
  };
  const setTime = (h: number, m: number) => {
    const base = selected || new Date();
    emit(new Date(base.getFullYear(), base.getMonth(), base.getDate(), h, m));
  };

  const today = new Date();
  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7; // weeks start on Monday
  const cells = Array.from({ length: 42 }, (_, i) => new Date(view.getFullYear(), view.getMonth(), 1 - offset + i));
  const dayDisabled = (d: Date) => !!minDate && new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59) < minDate;
  const hours = selected ? selected.getHours() : -1;
  const minutes = selected ? selected.getMinutes() : -1;

  const presets: { label: string; at: () => Date }[] = [
    { label: 'Now', at: () => { const d = new Date(); d.setSeconds(0, 0); return d; } },
    { label: 'In 1 hour', at: () => { const d = new Date(); d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5 + 60, 0, 0); return d; } },
    { label: 'Tomorrow 9 AM', at: () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d; } },
    { label: 'Next week', at: () => { const d = selected ? new Date(selected) : new Date(); d.setDate(d.getDate() + 7); if (!selected) d.setHours(9, 0, 0, 0); return d; } },
    { label: 'End of day', at: () => { const d = selected ? new Date(selected) : new Date(); d.setHours(23, 59, 0, 0); return d; } }
  ];

  const timeText = selected ? selected.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '';
  // Field label stays short (year only when it isn't this year); the footer shows it in full.
  const display = selected
    ? `${selected.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(selected.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) })} · ${timeText}`
    : '';
  const fullDisplay = selected ? `${selected.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${timeText}` : '';
  const rel = selected ? relativeLabel(selected) : '';

  return (
    <>
      <div className={cx('relative', className)}>
        <button type="button" ref={btnRef} disabled={disabled} onClick={() => (open ? setOpen(false) : openPicker())}
          aria-haspopup="dialog" aria-expanded={open}
          className={cx(inputClass, 'flex items-center gap-2 text-left disabled:opacity-50 disabled:cursor-not-allowed', clearable && selected && 'pr-8', open && 'border-violet-500')}>
          <CalendarDays className={cx('w-4 h-4 flex-shrink-0', selected ? 'text-violet-400' : 'text-zinc-500')} />
          <span className={cx('truncate', !selected && 'text-zinc-500')}>{display || placeholder}</span>
          {rel && <span className="ml-auto flex-shrink-0 text-[10px] font-semibold text-violet-300 bg-violet-500/10 rounded px-1.5 py-0.5">{rel}</span>}
        </button>
        {clearable && selected && !disabled && (
          <button type="button" title="Clear" onClick={() => onChange('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-zinc-500 hover:text-white hover:bg-zinc-800">
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
      {open && createPortal(
        <div ref={popRef} id="tila-datetime-popover" role="dialog" aria-label="Choose date and time"
          className="fixed z-[1000] bg-zinc-950 border border-zinc-700 rounded-2xl shadow-2xl shadow-black/70 overflow-y-auto overflow-x-hidden"
          style={pos ? { left: pos.left, top: pos.top, width: popW, maxHeight: pos.maxHeight } : { left: 0, top: 0, width: popW, visibility: 'hidden' }}>
          <div className="flex flex-wrap gap-1 px-3 pt-3">
            {presets.map((p) => (
              <button key={p.label} type="button" onClick={() => { const d = p.at(); emit(d); setView(new Date(d.getFullYear(), d.getMonth(), 1)); }}
                className="px-2 py-0.5 rounded-md text-[11px] text-zinc-300 bg-zinc-900 border border-zinc-800 hover:border-violet-500 hover:text-white">{p.label}</button>
            ))}
          </div>
          <div className="flex">
            <div className="flex-1 p-3">
              <div className="flex items-center justify-between mb-2">
                <button type="button" title="Previous month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}
                  className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800"><ChevronLeft className="w-4 h-4" /></button>
                <button type="button" title="Go to today" onClick={() => setView(new Date(today.getFullYear(), today.getMonth(), 1))}
                  className="text-sm font-semibold text-white hover:text-violet-300">
                  {view.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}
                </button>
                <button type="button" title="Next month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}
                  className="p-1 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800"><ChevronRight className="w-4 h-4" /></button>
              </div>
              <div className="grid grid-cols-7 gap-0.5 text-center">
                {WEEKDAYS.map((w) => <div key={w} className="text-[10px] font-semibold text-zinc-600 py-1">{w}</div>)}
                {cells.map((d) => {
                  const inMonth = d.getMonth() === view.getMonth();
                  const isSel = !!selected && sameDay(d, selected);
                  const isToday = sameDay(d, today);
                  const off = dayDisabled(d);
                  const weekend = d.getDay() === 0 || d.getDay() === 6;
                  return (
                    <button key={d.toISOString()} type="button" disabled={off} onClick={() => { pickDay(d); if (!inMonth) setView(new Date(d.getFullYear(), d.getMonth(), 1)); }}
                      className={cx('h-8 rounded-lg text-xs transition-colors relative',
                        isSel ? 'bg-violet-600 text-white font-bold shadow-lg shadow-violet-900/40'
                          : off ? 'text-zinc-700 cursor-not-allowed'
                            : inMonth ? cx(weekend ? 'text-zinc-400' : 'text-zinc-200', 'hover:bg-zinc-800') : 'text-zinc-600 hover:bg-zinc-900',
                        isToday && !isSel && 'ring-1 ring-inset ring-violet-500/70 text-violet-200 font-semibold')}>
                      {d.getDate()}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="w-[92px] border-l border-zinc-800 flex flex-col">
              <div className="flex items-center justify-center gap-1 py-2 text-[10px] font-semibold text-zinc-500 border-b border-zinc-800"><Clock3 className="w-3 h-3" />Time</div>
              <div className="flex h-[248px]">
                <div ref={hourRef} className="flex-1 overflow-y-auto py-1">
                  {Array.from({ length: 24 }, (_, h) => (
                    <button key={h} type="button" aria-label={`${pad2(h)} hours`} data-on={h === hours ? '1' : '0'} onClick={() => setTime(h, minutes < 0 ? 0 : minutes)}
                      className={cx('w-full py-1 text-xs rounded-md', h === hours ? 'bg-violet-600 text-white font-bold' : 'text-zinc-300 hover:bg-zinc-800')}>
                      {pad2(h)}
                    </button>
                  ))}
                </div>
                <div ref={minuteRef} className="flex-1 overflow-y-auto py-1 border-l border-zinc-900">
                  {[...new Set([...MINUTES, ...(minutes >= 0 && minutes % 5 ? [minutes] : [])])].sort((a, b) => a - b).map((m) => (
                    <button key={m} type="button" aria-label={`${pad2(m)} minutes`} data-on={m === minutes ? '1' : '0'} onClick={() => setTime(hours < 0 ? 9 : hours, m)}
                      className={cx('w-full py-1 text-xs rounded-md', m === minutes ? 'bg-violet-600 text-white font-bold' : 'text-zinc-300 hover:bg-zinc-800')}>
                      :{pad2(m)}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 px-3 py-2 border-t border-zinc-800 bg-zinc-900/40">
            <span className="text-[11px] text-zinc-400 truncate">{selected ? fullDisplay : 'No date chosen'}</span>
            <div className="flex-1" />
            {clearable && selected && <button type="button" onClick={() => onChange('')} className="text-[11px] text-zinc-500 hover:text-white">Clear</button>}
            <Btn size="sm" onClick={() => setOpen(false)}>Done</Btn>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

export const Card: React.FC<{ title?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode; className?: string }> = ({ title, actions, children, className }) => (
  <div className={cx('bg-zinc-950 border border-zinc-800 rounded-xl', className)}>
    {(title || actions) && (
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4 sm:py-3 border-b border-zinc-800/80">
        <div className="text-sm font-bold text-white min-w-0">{title}</div>
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      </div>
    )}
    <div className="p-3.5 sm:p-4">{children}</div>
  </div>
);

export const Stat: React.FC<{ label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: 'violet' | 'emerald' | 'amber' | 'sky' | 'zinc' }> = ({ label, value, sub, tone = 'violet' }) => {
  const t = { violet: 'text-violet-400', emerald: 'text-emerald-400', amber: 'text-amber-400', sky: 'text-sky-400', zinc: 'text-zinc-300' }[tone];
  return (
    <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
      <div className="text-[11px] uppercase tracking-wide text-zinc-500 font-semibold">{label}</div>
      <div className={cx('text-2xl font-bold mt-1', t)}>{value}</div>
      {sub && <div className="text-[11px] text-zinc-500 mt-1">{sub}</div>}
    </div>
  );
};

const BADGE_TONES: Record<string, string> = {
  draft: 'bg-zinc-800 text-zinc-300',
  approved: 'bg-sky-900/50 text-sky-300',
  published: 'bg-emerald-900/50 text-emerald-300',
  archived: 'bg-zinc-900 text-zinc-500',
  active: 'bg-emerald-900/50 text-emerald-300',
  disabled: 'bg-red-900/40 text-red-300',
  suspended: 'bg-red-900/40 text-red-300',
  expired: 'bg-amber-900/40 text-amber-300',
  pending: 'bg-amber-900/40 text-amber-300',
  live: 'bg-emerald-900/50 text-emerald-300',
  scheduled: 'bg-sky-900/50 text-sky-300',
  closed: 'bg-zinc-800 text-zinc-400',
  evaluated: 'bg-violet-900/50 text-violet-300',
  Easy: 'bg-emerald-900/40 text-emerald-300',
  Medium: 'bg-amber-900/40 text-amber-300',
  Hard: 'bg-red-900/40 text-red-300',
  solved: 'bg-emerald-900/50 text-emerald-300',
  attempted: 'bg-amber-900/40 text-amber-300',
  accepted: 'bg-emerald-900/50 text-emerald-300',
  wrong_answer: 'bg-red-900/40 text-red-300',
  global: 'bg-violet-900/40 text-violet-300',
  college: 'bg-sky-900/40 text-sky-300',
  ai: 'bg-fuchsia-900/40 text-fuchsia-300'
};

export const Badge: React.FC<{ children: React.ReactNode; tone?: string; className?: string }> = ({ children, tone, className }) => (
  <span className={cx('inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-semibold whitespace-nowrap', BADGE_TONES[tone || String(children)] || 'bg-zinc-800 text-zinc-300', className)}>
    {String(children).replace(/_/g, ' ')}
  </span>
);

export const Modal: React.FC<{ title: string; onClose: () => void; children: React.ReactNode; wide?: boolean; footer?: React.ReactNode }> = ({ title, onClose, children, wide, footer }) => (
  <div className="fixed inset-0 z-[150] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4" onClick={onClose}>
    <div className={cx('w-full bg-zinc-950 border border-zinc-800 rounded-2xl shadow-2xl flex flex-col max-h-[92dvh]', wide ? 'max-w-5xl' : 'max-w-lg')} onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between gap-2 px-4 py-3 sm:px-5 sm:py-4 border-b border-zinc-800">
        <h3 className="text-sm sm:text-base font-bold text-white truncate">{title}</h3>
        <button onClick={onClose} className="text-zinc-500 hover:text-white p-1 flex-shrink-0"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-4 sm:p-5 overflow-y-auto">{children}</div>
      {footer && <div className="px-4 py-3 sm:px-5 border-t border-zinc-800 flex flex-wrap items-center justify-end gap-2">{footer}</div>}
    </div>
  </div>
);

export const Empty: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="text-center text-sm text-zinc-500 py-10">{children}</div>
);

export const Spinner: React.FC<{ label?: string }> = ({ label = 'Loading...' }) => (
  <div className="flex items-center justify-center gap-2 text-zinc-500 text-sm py-10"><Loader2 className="w-4 h-4 animate-spin" />{label}</div>
);

export const Table: React.FC<{ head: React.ReactNode[]; children: React.ReactNode; className?: string }> = ({ head, children, className }) => (
  <div className={cx('overflow-x-auto -mx-1 px-1', className)}>
    <table className="w-full text-sm">
      <thead>
        <tr className="text-left text-[11px] uppercase tracking-wide text-zinc-500 border-b border-zinc-800">
          {head.map((h, i) => <th key={i} className="py-2 px-2.5 sm:px-3 font-semibold whitespace-nowrap">{h}</th>)}
        </tr>
      </thead>
      <tbody className="divide-y divide-zinc-900">{children}</tbody>
    </table>
  </div>
);

export const Td: React.FC<React.TdHTMLAttributes<HTMLTableCellElement>> = ({ className, ...rest }) => <td {...rest} className={cx('py-2 px-2.5 sm:px-3 text-zinc-300 align-top', className)} />;

export const Tabs: React.FC<{ tabs: { id: string; label: string }[]; active: string; onChange: (id: string) => void }> = ({ tabs, active, onChange }) => (
  <div className="flex gap-1 border-b border-zinc-800 mb-4 overflow-x-auto">
    {tabs.map((t) => (
      <button key={t.id} onClick={() => onChange(t.id)}
        className={cx('px-3 py-2 text-xs font-semibold border-b-2 -mb-px whitespace-nowrap', active === t.id ? 'border-violet-500 text-white' : 'border-transparent text-zinc-500 hover:text-zinc-300')}>
        {t.label}
      </button>
    ))}
  </div>
);

export const PageHeader: React.FC<{ title: string; subtitle?: React.ReactNode; actions?: React.ReactNode }> = ({ title, subtitle, actions }) => (
  <div className="flex flex-wrap items-start justify-between gap-3 mb-4 sm:mb-5">
    <div className="min-w-0">
      <h1 className="text-lg sm:text-xl font-bold text-white">{title}</h1>
      {subtitle && <p className="text-xs sm:text-sm text-zinc-500 mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export const DesktopOnlyGate: React.FC<{
  feature: string;
  description?: string;
  availableHint?: string;
  onBack?: () => void;
  backLabel?: string;
}> = ({
  feature,
  description = 'This workspace includes code editing, proctored tools, or bulk authoring designed for a larger screen and physical keyboard.',
  availableHint = 'On mobile, you can still view your dashboard, progress, learning materials, leaderboards, and assessment schedule.',
  onBack,
  backLabel = 'Back to Dashboard'
}) => (
  <div className="flex items-center justify-center py-8 px-2 sm:px-4">
    <div className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl p-6 text-center space-y-4">
      <div className="w-12 h-12 rounded-2xl bg-violet-600/15 border border-violet-500/30 text-violet-400 flex items-center justify-center mx-auto">
        <Monitor className="w-6 h-6" />
      </div>
      <div>
        <div className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-amber-900/30 text-amber-300 border border-amber-800/40 mb-2">
          Desktop / Laptop Required
        </div>
        <h2 className="text-lg font-bold text-white">{feature}</h2>
        <p className="text-xs sm:text-sm text-zinc-400 mt-2 leading-relaxed">{description}</p>
      </div>
      <div className="text-[11px] text-zinc-500 bg-zinc-900/50 border border-zinc-800/80 rounded-xl p-3 leading-relaxed">
        {availableHint}
      </div>
      {onBack && (
        <Btn onClick={onBack} className="w-full">{backLabel}</Btn>
      )}
    </div>
  </div>
);

// Multi-select of checkboxes used for departments/batches.
export const CheckList: React.FC<{ options: string[]; value: string[]; onChange: (v: string[]) => void; emptyText?: string }> = ({ options, value, onChange, emptyText = 'None defined' }) => (
  options.length === 0 ? <div className="text-xs text-zinc-600">{emptyText}</div> : (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = value.includes(o);
        return (
          <button type="button" key={o} onClick={() => onChange(on ? value.filter((x) => x !== o) : [...value, o])}
            className={cx('px-2.5 py-1 rounded-md text-xs border', on ? 'bg-violet-600/30 border-violet-500 text-white' : 'bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-white')}>
            {o}
          </button>
        );
      })}
    </div>
  )
);

// Comma/newline separated list editor.
export const ListInput: React.FC<{ value: string[]; onChange: (v: string[]) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => {
  const [text, setText] = useState(value.join(', '));
  useEffect(() => { setText(value.join(', ')); }, [value.join('|')]);
  return (
    <TextInput value={text} placeholder={placeholder}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => onChange(text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))} />
  );
};

/**
 * Cached async loader: { data, loading, refreshing, error, reload, setData }.
 *
 * Cached data (same key + deps) renders instantly; a background refresh follows
 * when it is older than a few seconds. Any write through the API, or returning to
 * the browser tab, refreshes mounted views. `loading` is only true when there is
 * nothing to show yet, so revisiting a tab never flashes a spinner.
 *
 * Pass every value the fetch depends on in `deps` (they are part of the cache key).
 */
export function useLoad<T>(fn: () => Promise<T>, deps: any[] = [], key?: string) {
  const cacheKey = `${key ?? fn.toString()}|${JSON.stringify(deps)}`;
  const initial = dataCache.get(cacheKey);
  const [data, setDataState] = useState<T | null>(initial ? initial.data : null);
  const [loading, setLoading] = useState(!initial);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const forceRef = useRef(false);
  const fnRef = useRef(fn);
  fnRef.current = fn;

  useEffect(() => {
    let alive = true;
    const cachedEntry = dataCache.get(cacheKey);
    if (cachedEntry) {
      setDataState(cachedEntry.data);
      setLoading(false);
    } else {
      setDataState(null);
      setLoading(true);
    }
    if (cachedEntry && dataCache.isFresh(cacheKey) && !forceRef.current) return () => { alive = false; };
    forceRef.current = false;
    setRefreshing(true);
    setError('');
    dataCache.fetch(cacheKey, fnRef.current)
      .then((d) => { if (alive) setDataState(d as T); })
      .catch((e) => { if (alive) setError(e?.message || 'Failed to load'); })
      .finally(() => { if (alive) { setLoading(false); setRefreshing(false); } });
    return () => { alive = false; };
  }, [cacheKey, tick]);

  // Refetch when something was changed anywhere in the app.
  useEffect(() => dataCache.subscribe(() => setTick((t) => t + 1)), []);

  const reload = () => { forceRef.current = true; setTick((t) => t + 1); };
  // Optimistic local update that also updates the cache.
  const setData = (v: T | null) => { dataCache.set(cacheKey, v); setDataState(v); };
  return { data, loading, refreshing, error, reload, setData };
}

export const fmtDate = (d?: string | Date | null) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');

// <input type="datetime-local"> value helpers (local time)
export const toLocalInput = (d: Date | string | null | undefined) => {
  if (!d) return '';
  const x = new Date(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}T${pad(x.getHours())}:${pad(x.getMinutes())}`;
};

export const downloadCsv = (filename: string, rows: (string | number)[][]) => {
  const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

// Image inside Markdown. Only our own /api/media URLs, https URLs and raster data:
// URLs are shown (resolveMediaUrl); anything else renders as plain text. Click to enlarge.
const MdImage: React.FC<{ alt: string; src: string }> = ({ alt, src }) => {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!src) {
    return (
      <span className="inline-flex items-center gap-1.5 px-2 py-1 my-1 rounded-md bg-zinc-800 text-[11px] text-zinc-400">
        <Loader2 className="w-3 h-3 animate-spin" />{alt || 'Uploading image...'}
      </span>
    );
  }
  const url = resolveMediaUrl(src);
  if (!url || failed) return <span className="text-[11px] text-zinc-500">[image{alt ? `: ${alt}` : ''} unavailable]</span>;
  return (
    <>
      <img src={url} alt={alt} loading="lazy" draggable={false} onError={() => setFailed(true)} onClick={() => setOpen(true)}
        className="inline-block max-w-full max-h-[420px] my-1.5 rounded-lg border border-zinc-800 bg-white/5 cursor-zoom-in align-middle" />
      {open && createPortal(
        <div id="tila-image-lightbox" className="fixed inset-0 z-[400] bg-black/90 flex items-center justify-center p-6 cursor-zoom-out" onClick={() => setOpen(false)}>
          <img src={url} alt={alt} draggable={false} className="max-w-full max-h-full rounded-lg bg-white/5" />
        </div>,
        document.body
      )}
    </>
  );
};

// Minimal, safe Markdown renderer (headings, lists, code blocks, bold/italic/inline code, images).
// Builds React elements; never injects HTML.
const inline = (text: string, keyBase: string): React.ReactNode[] => {
  const parts: React.ReactNode[] = [];
  const re = /(!\[[^\]\n]*\]\([^)\s]*\)|`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('![')) {
      const im = tok.match(/^!\[([^\]]*)\]\(([^)\s]*)\)$/)!;
      parts.push(<MdImage key={`${keyBase}-${i++}`} alt={im[1]} src={im[2]} />);
    } else if (tok.startsWith('`')) parts.push(<code key={`${keyBase}-${i++}`} className="px-1 py-0.5 rounded bg-zinc-800 text-violet-300 text-[0.85em]">{tok.slice(1, -1)}</code>);
    else if (tok.startsWith('**')) parts.push(<strong key={`${keyBase}-${i++}`} className="text-white">{tok.slice(2, -2)}</strong>);
    else parts.push(<em key={`${keyBase}-${i++}`}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
};

export const Markdown: React.FC<{ text: string; className?: string }> = ({ text, className }) => {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const out: React.ReactNode[] = [];
  let i = 0;
  let k = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      const code: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i++]);
      i++;
      out.push(<pre key={k++} className="bg-zinc-900 border border-zinc-800 rounded-lg p-3 text-xs font-mono text-zinc-200 overflow-x-auto my-2">{code.join('\n')}</pre>);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const size = ['text-lg', 'text-base', 'text-sm', 'text-sm'][h[1].length - 1];
      out.push(<div key={k++} className={cx(size, 'font-bold text-white mt-3 mb-1')}>{inline(h[2], `h${k}`)}</div>);
      i++;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const items: string[] = [];
      const ordered = /^\s*\d+\./.test(line);
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*]|\d+\.)\s+/, ''));
      const List = ordered ? 'ol' : 'ul';
      out.push(<List key={k++} className={cx('my-1 pl-5 space-y-0.5', ordered ? 'list-decimal' : 'list-disc')}>{items.map((it, j) => <li key={j}>{inline(it, `l${k}-${j}`)}</li>)}</List>);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4})\s|^\s*([-*]|\d+\.)\s|^\s*```/.test(lines[i])) para.push(lines[i++]);
    out.push(<p key={k++} className="my-1.5 whitespace-pre-wrap">{inline(para.join('\n'), `p${k}`)}</p>);
  }
  return <div className={cx('text-sm text-zinc-300 leading-relaxed', className)}>{out}</div>;
};
