// Codeforces problem browser. Problems are solved on codeforces.com (the Codeforces API
// has no statements or test cases); a linked handle shows which ones are accepted.
import React, { useEffect, useState } from 'react';
import { ExternalLink, CheckCircle2, RefreshCw, Link2, Unlink, ChevronLeft, ChevronRight } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { Badge, Btn, Empty, Notify, Select, Spinner, Table, Td, TextInput, cx, useLoad } from './ui';

const RATING_BANDS: { label: string; min?: number; max?: number }[] = [
  { label: 'Any rating' },
  { label: '800 – 1000', min: 800, max: 1000 },
  { label: '1100 – 1300', min: 1100, max: 1300 },
  { label: '1400 – 1600', min: 1400, max: 1600 },
  { label: '1700 – 1900', min: 1700, max: 1900 },
  { label: '2000 – 2400', min: 2000, max: 2400 },
  { label: '2500+', min: 2500 }
];

const rankColor = (rank: string) => (
  /legendary|international grandmaster|^grandmaster/i.test(rank) ? 'text-red-400'
    : /master/i.test(rank) ? 'text-amber-400'
      : /candidate/i.test(rank) ? 'text-fuchsia-400'
        : /expert/i.test(rank) ? 'text-blue-400'
          : /specialist/i.test(rank) ? 'text-cyan-400'
            : /pupil/i.test(rank) ? 'text-emerald-400' : 'text-zinc-400'
);

const useDebounced = (value: string, ms = 350) => {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
};

export const HandleBar: React.FC<{ notify: Notify; onChange: () => void }> = ({ notify, onChange }) => {
  const [refresh, setRefresh] = useState(0);
  const { data, loading, error, reload } = useLoad(() => platformApi.codeforces.me(refresh > 0), [refresh], 'cf:me');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const me: any = data;

  const link = async () => {
    setBusy(true);
    try {
      await platformApi.codeforces.setHandle(input.trim());
      notify('Codeforces handle linked', 'success');
      setInput('');
      reload();
      onChange();
    } catch (e: any) { notify(e.message, 'error'); } finally { setBusy(false); }
  };
  const unlink = async () => {
    setBusy(true);
    try { await platformApi.codeforces.unlink(); reload(); onChange(); } catch (e: any) { notify(e.message, 'error'); } finally { setBusy(false); }
  };

  if (loading) return <div className="h-14" />;
  if (me?.handle) {
    return (
      <div className="flex flex-wrap items-center gap-3 mb-4 px-4 py-3 rounded-xl border border-zinc-800 bg-zinc-950">
        {me.avatar && <img src={me.avatar} alt="" className="w-8 h-8 rounded-lg object-cover" referrerPolicy="no-referrer"
          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} />}
        <div>
          <a href={`https://codeforces.com/profile/${encodeURIComponent(me.handle)}`} target="_blank" rel="noopener noreferrer" className={cx('font-semibold hover:underline', rankColor(me.rank))}>{me.handle}</a>
          <div className="text-[11px] text-zinc-500">{me.rank}{me.rating ? ` · rating ${me.rating}` : ''}{me.maxRating ? ` (max ${me.maxRating})` : ''}</div>
        </div>
        <div className="text-sm text-zinc-300 ml-2"><span className="font-bold text-emerald-400">{me.solvedCount}</span> solved on Codeforces</div>
        <div className="flex-1" />
        <Btn size="sm" variant="ghost" loading={busy} title="Check Codeforces again for new accepted solutions" onClick={() => { setRefresh((r) => r + 1); onChange(); }}><RefreshCw className="w-3.5 h-3.5" />Refresh</Btn>
        <Btn size="sm" variant="ghost" disabled={busy} onClick={unlink}><Unlink className="w-3.5 h-3.5" />Unlink</Btn>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 mb-4 px-4 py-3 rounded-xl border border-zinc-800 bg-zinc-950">
      <Link2 className="w-4 h-4 text-violet-400" />
      <span className="text-sm text-zinc-300">Link your Codeforces handle to see which problems you've solved.</span>
      {error && <span className="text-xs text-red-400">{error}</span>}
      <div className="flex-1" />
      <TextInput value={input} onChange={(e) => setInput(e.target.value)} placeholder="Codeforces handle" className="!w-52 !py-1.5"
        onKeyDown={(e) => { if (e.key === 'Enter' && input.trim()) link(); }} />
      <Btn size="sm" loading={busy} disabled={!input.trim()} onClick={link}>Link</Btn>
    </div>
  );
};

export const CodeforcesPanel: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [searchText, setSearchText] = useState('');
  const search = useDebounced(searchText);
  const [tag, setTag] = useState('');
  const [band, setBand] = useState(0);
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  useEffect(() => setPage(1), [search, tag, band, status]);

  const { data: tagData } = useLoad(() => platformApi.codeforces.tags(), [], 'cf:tags');
  const r = RATING_BANDS[band];
  const { data, loading, error } = useLoad(
    () => platformApi.codeforces.problems({ search, tag, minRating: r.min, maxRating: r.max, status, page, limit: 25 }),
    [search, tag, band, status, page, version], 'cf:problems'
  );
  const res: any = data;
  const tags: string[] = (tagData as any)?.tags || [];

  return (
    <div>
      <HandleBar notify={notify} onChange={() => setVersion((v) => v + 1)} />
      <div className="flex flex-wrap gap-2 mb-3">
        <TextInput placeholder="Search by name or id (e.g. 4A)" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="!w-72" />
        <Select value={String(band)} onChange={(e) => setBand(Number(e.target.value))} className="!w-40">
          {RATING_BANDS.map((b, i) => <option key={b.label} value={String(i)}>{b.label}</option>)}
        </Select>
        <Select value={tag} onChange={(e) => setTag(e.target.value)} className="!w-52">
          <option value="">All tags</option>
          {tags.map((t) => <option key={t} value={t}>{t}</option>)}
        </Select>
        {res?.handle && (
          <Select value={status} onChange={(e) => setStatus(e.target.value)} className="!w-36">
            <option value="">Any status</option><option value="unsolved">Unsolved</option><option value="solved">Solved</option>
          </Select>
        )}
        <div className="flex-1" />
        {res && <span className="self-center text-xs text-zinc-500">{res.total.toLocaleString()} problem{res.total === 1 ? '' : 's'}</span>}
      </div>

      {loading && !res ? <Spinner label="Loading problems from Codeforces..." /> : error ? <Empty>{error}</Empty> : !res?.items?.length ? <Empty>No problems match these filters.</Empty> : (
        <>
          <Table head={['', 'Problem', 'Rating', 'Tags', 'Solved by', '']}>
            {res.items.map((p: any) => (
              <tr key={p.key} className={cx('hover:bg-zinc-900/40', p.solved && 'bg-emerald-950/20')}>
                <Td className="w-6">{p.solved && <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-label="Solved" />}</Td>
                <Td>
                  <div className="text-white">{p.name}</div>
                  <div className="text-[11px] text-zinc-500">{p.key}</div>
                </Td>
                <Td>{p.rating ? <span className="flex items-center gap-1.5"><Badge>{p.difficulty}</Badge><span className="text-xs text-zinc-400">{p.rating}</span></span> : <span className="text-xs text-zinc-600">unrated</span>}</Td>
                <Td><div className="flex flex-wrap gap-1 max-w-md">{p.tags.slice(0, 4).map((t: string) => (
                  <button key={t} onClick={() => setTag(t)} className="px-1.5 py-0.5 rounded bg-zinc-800 text-[10px] text-zinc-300 hover:bg-zinc-700">{t}</button>
                ))}{p.tags.length > 4 && <span className="text-[10px] text-zinc-600">+{p.tags.length - 4}</span>}</div></Td>
                <Td className="text-xs text-zinc-400">{p.solvedCount.toLocaleString()}</Td>
                <Td>
                  <a href={p.url} target="_blank" rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-zinc-900 border border-zinc-800 text-zinc-300 hover:text-white hover:border-zinc-600 whitespace-nowrap">
                    Solve on Codeforces<ExternalLink className="w-3 h-3" />
                  </a>
                </Td>
              </tr>
            ))}
          </Table>
          <div className="flex items-center justify-between mt-3 text-xs text-zinc-500">
            <span>Problems and data from <a href="https://codeforces.com" target="_blank" rel="noopener noreferrer" className="underline hover:text-zinc-300">Codeforces</a>. Solve them there; your accepted solutions show up here after Refresh.</span>
            <div className="flex items-center gap-2">
              <Btn size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="w-3.5 h-3.5" /></Btn>
              <span>Page {res.page} of {res.pages}</span>
              <Btn size="sm" variant="ghost" disabled={page >= res.pages} onClick={() => setPage(page + 1)}><ChevronRight className="w-3.5 h-3.5" /></Btn>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
