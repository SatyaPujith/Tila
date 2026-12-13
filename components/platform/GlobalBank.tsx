// The global question bank: TILA questions + every Codeforces problem, grouped by topic
// in learning order and numbered once (#1, #2, ...) across the whole bank.
import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, CheckCircle2, CircleDot, ChevronLeft, ChevronRight, Play } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { Badge, Btn, Empty, Notify, Select, Spinner, Tabs, TextInput, cx, useLoad } from './ui';
import { HandleBar } from './CodeforcesPanel';

const useDebounced = (value: string, ms = 350) => {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
};

export const GlobalBank: React.FC<{ notify: Notify; onOpen: (questionId: string) => void; initialTopic?: string; showHandle?: boolean }> = ({ notify, onOpen, initialTopic, showHandle = true }) => {
  const [topic, setTopic] = useState(initialTopic || '');
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [difficulty, setDifficulty] = useState('');
  // Two separate tabs: our own NextGen questions first, Codeforces on demand.
  const [source, setSource] = useState<'tila' | 'codeforces'>('tila');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const listTop = useRef<HTMLDivElement>(null);
  useEffect(() => { if (initialTopic !== undefined) setTopic(initialTopic); }, [initialTopic]);
  useEffect(() => setPage(1), [topic, search, difficulty, source, status]);

  const { data, loading, error } = useLoad(
    () => platformApi.globalBank({ topic, search, difficulty, source, status, page, limit: 50 }),
    [topic, search, difficulty, source, status, page, version], 'global-bank'
  );
  const res: any = data;
  const goPage = (p: number) => { setPage(p); listTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };

  // Topic headings inside the list: shown whenever the topic changes between rows.
  const rows: React.ReactNode[] = [];
  let lastTopic = '';
  for (const it of res?.items || []) {
    if (it.topic !== lastTopic) {
      const t = res.topics.find((x: any) => x.name === it.topic);
      rows.push(
        <div key={`h-${it.topic}-${it.no}`} className="sticky top-0 z-[1] flex items-baseline gap-2 px-3 py-2 bg-zinc-950/95 backdrop-blur border-b border-zinc-800">
          <span className="text-sm font-bold text-white">{it.topic}</span>
          {t && <span className="text-[11px] text-zinc-500">{t.count.toLocaleString()} problems · from #{t.first.toLocaleString()}</span>}
        </div>
      );
      lastTopic = it.topic;
    }
    const solved = it.status === 'solved';
    rows.push(
      <div key={`${it.source}-${it.id}`} className={cx('flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 px-3 py-2 border-b border-zinc-900 hover:bg-zinc-900/40', solved && 'bg-emerald-950/15')}>
        <span className="w-12 sm:w-14 shrink-0 text-right font-mono text-xs text-zinc-500">#{it.no.toLocaleString()}</span>
        <span className="w-4 shrink-0">
          {solved ? <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-label="Solved" />
            : it.status === 'attempted' ? <CircleDot className="w-4 h-4 text-amber-400" aria-label="Attempted" /> : null}
        </span>
        <div className="flex-1 min-w-[10rem]">
          <div className="flex items-center gap-2">
            <span className="text-sm text-white truncate">{it.title}</span>
            {it.source === 'tila'
              ? <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold bg-violet-600/25 text-violet-200">NextGen</span>
              : <span className="shrink-0 px-1.5 py-0.5 rounded text-[9px] font-bold bg-sky-900/40 text-sky-300">CF {it.id}</span>}
          </div>
          {it.source === 'codeforces' && it.tags?.length > 0 && <div className="text-[10px] text-zinc-600 truncate">{it.tags.join(' · ')}</div>}
        </div>
        <span className="sm:w-28 shrink-0 flex items-center gap-1.5">
          {it.difficulty !== 'Unrated' ? <Badge>{it.difficulty}</Badge> : <span className="text-[10px] text-zinc-600">unrated</span>}
          {it.rating && <span className="text-[11px] text-zinc-500">{it.rating}</span>}
        </span>
        <span className="sm:w-36 shrink-0 flex justify-end">
          {it.source === 'tila' ? (
            <Btn size="sm" variant={solved ? 'outline' : 'primary'} onClick={() => onOpen(it.id)}><Play className="w-3 h-3" />{solved ? 'Open' : 'Solve here'}</Btn>
          ) : (
            <a href={it.url} target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600 whitespace-nowrap">
              Codeforces<ExternalLink className="w-3 h-3" />
            </a>
          )}
        </span>
      </div>
    );
  }

  return (
    <div>
      <Tabs
        active={source}
        onChange={(s) => setSource(s as 'tila' | 'codeforces')}
        tabs={[
          { id: 'tila', label: `NextGen${res ? ` (${res.tilaCount.toLocaleString()})` : ''}` },
          { id: 'codeforces', label: `Codeforces${res ? ` (${res.codeforcesCount.toLocaleString()})` : ''}` }
        ]}
      />
      {showHandle && source === 'codeforces' && <HandleBar notify={notify} onChange={() => setVersion((v) => v + 1)} />}
      <div className="grid grid-cols-1 lg:grid-cols-[230px_1fr] gap-4">
        {/* Topics in learning order */}
        <aside className="lg:sticky lg:top-4 self-start border border-zinc-800 rounded-xl bg-zinc-950 overflow-hidden">
          <div className="px-3 py-2 text-[11px] font-semibold text-zinc-500 border-b border-zinc-800">TOPICS (in order)</div>
          <div className="max-h-[70vh] overflow-y-auto py-1">
            <button onClick={() => setTopic('')}
              className={cx('w-full flex items-center justify-between px-3 py-1.5 text-left text-xs', !topic ? 'bg-violet-600/20 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-900')}>
              <span>All topics</span>
              {res && <span className="text-[10px] text-zinc-500">{(source === 'tila' ? res.tilaCount : res.codeforcesCount).toLocaleString()}</span>}
            </button>
            {(res?.topics || []).map((t: any, i: number) => (
              <button key={t.name} onClick={() => setTopic(t.name)}
                className={cx('w-full flex items-center gap-2 px-3 py-1.5 text-left text-xs', topic === t.name ? 'bg-violet-600/20 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-900')}>
                <span className="w-5 text-[10px] text-zinc-600">{i + 1}.</span>
                <span className="flex-1 truncate">{t.name}</span>
                <span className="text-[10px] text-zinc-500">{t.count.toLocaleString()}</span>
              </button>
            ))}
          </div>
        </aside>

        <div ref={listTop} className="min-w-0">
          <div className="flex flex-wrap gap-2 mb-3">
            <TextInput placeholder="Search title, #number or Codeforces id (4A)" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="w-full sm:!w-80" />
            <Select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className="!w-36 flex-1 sm:flex-none">
              <option value="">Any level</option><option>Easy</option><option>Medium</option><option>Hard</option>
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!w-36 flex-1 sm:flex-none">
              <option value="">Any status</option><option value="unsolved">Unsolved</option><option value="solved">Solved</option>
            </Select>
            <div className="flex-1" />
            {res && <span className="self-center text-xs text-zinc-500">{res.total.toLocaleString()} problem{res.total === 1 ? '' : 's'}</span>}
          </div>

          {loading && !res ? <Spinner label="Loading the question bank..." /> : error ? <Empty>{error}</Empty> : !res?.items?.length ? <Empty>No problems match these filters.</Empty> : (
            <>
              <div className="border border-zinc-800 rounded-xl overflow-hidden">{rows}</div>
              <div className="flex flex-wrap items-center justify-between gap-2 mt-3 text-xs text-zinc-500">
                <span>
                  {source === 'tila'
                    ? 'NextGen questions open in the NextGen editor, where you can run and submit them here. Switch to the Codeforces tab for more practice.'
                    : <>Codeforces problems open on <a href="https://codeforces.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-zinc-300">codeforces.com</a>
                        {res.handle ? '; your accepted ones are ticked.' : '; link your handle above to see which you solved.'}</>}
                </span>
                <div className="flex items-center gap-1">
                  <Btn size="sm" variant="ghost" disabled={res.page <= 1} onClick={() => goPage(1)}>First</Btn>
                  <Btn size="sm" variant="ghost" disabled={res.page <= 1} onClick={() => goPage(res.page - 1)}><ChevronLeft className="w-3.5 h-3.5" /></Btn>
                  <span className="px-1">Page {res.page.toLocaleString()} of {res.pages.toLocaleString()}</span>
                  <Btn size="sm" variant="ghost" disabled={res.page >= res.pages} onClick={() => goPage(res.page + 1)}><ChevronRight className="w-3.5 h-3.5" /></Btn>
                  <Btn size="sm" variant="ghost" disabled={res.page >= res.pages} onClick={() => goPage(res.pages)}>Last</Btn>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
