import React, { useEffect, useState } from 'react';
import { Plus, Trash2, Upload, Sparkles, Eye, Pencil, BarChart3, Download, RefreshCw, ArrowUp, ArrowDown, X, Monitor } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import {
  Badge, Btn, Card, CheckList, DesktopOnlyGate, Empty, Field, Markdown, Modal, Notify, PageHeader, Select, Spinner, Stat, Table, Td, Tabs,
  DateTimeInput, RichTextArea, TextArea, TextInput, downloadCsv, fmtDate, toLocalInput, useLoad, cx
} from './ui';
import { QuestionManager, QuestionEditor, MCQEditor } from './QuestionManager';
import { AudiencePicker, LeaderboardPanel } from './shared';
import { LANGUAGE_LABELS } from './coding';
import { AutoGrid, DashboardGrid, ShowMore, Widget } from './DashboardGrid';
import { useIsMobileDevice } from './proctoring';

export type LecturerSection = 'dashboard' | 'questions' | 'assessments' | 'materials' | 'leaderboard';
const ALL_LANGS = ['python', 'javascript', 'java', 'cpp', 'c'];

// ---------------- Assessment builder ----------------

const QuestionPicker: React.FC<{ selected: string[]; onAdd: (q: any) => void }> = ({ selected, onAdd }) => {
  const [scope, setScope] = useState<'college' | 'global'>('college');
  const [search, setSearch] = useState('');
  const { data, loading } = useLoad(async () => {
    if (scope === 'global') return (await platformApi.questions.practice({ scope: 'global', search, limit: 100 })).items;
    const all = await platformApi.questions.manage({ scope: 'college', search });
    return all.filter((q: any) => q.status === 'approved' || q.status === 'published');
  }, [scope, search]);
  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-2 mb-2">
        <Select value={scope} onChange={(e) => setScope(e.target.value as any)} className="sm:!w-48">
          <option value="college">College bank (approved)</option>
          <option value="global">NextGen global bank</option>
        </Select>
        <TextInput placeholder="Search..." value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="max-h-64 overflow-y-auto border border-zinc-800 rounded-lg divide-y divide-zinc-900">
        {loading ? <Spinner /> : !(data as any[])?.length ? <Empty>No questions found.</Empty> : (data as any[]).map((q) => (
          <div key={q.id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
            <span className="flex-1 text-white truncate">{q.title}</span>
            <span className="text-xs text-zinc-500">{q.topic}</span>
            <Badge>{q.difficulty}</Badge>
            <Btn size="sm" variant="outline" disabled={selected.includes(String(q.id))} onClick={() => onAdd({ ...q, scope })}>
              {selected.includes(String(q.id)) ? 'Added' : <><Plus className="w-3 h-3" />Add</>}
            </Btn>
          </div>
        ))}
      </div>
    </div>
  );
};

const marksFor = (difficulty: string) => (difficulty === 'Hard' ? 30 : difficulty === 'Medium' ? 20 : 10);

const AssessmentEditor: React.FC<{ id: string | null; user: any; notify: Notify; onClose: (changed: boolean) => void }> = ({ id, user, notify, onClose }) => {
  const now = Date.now();
  const [a, setA] = useState<any>(id ? null : {
    title: '', description: '', type: 'test',
    startAt: toLocalInput(new Date(now + 3600_000)), endAt: toLocalInput(new Date(now + 3 * 3600_000)), durationMinutes: 60,
    attemptsAllowed: 1, randomizeOrder: false, aiAssistAllowed: false, negativeMarkingPercent: 0, resultPolicy: 'after_close',
    allowedLanguages: [...ALL_LANGS], audience: { departments: [], batches: [] }, questions: [],
    proctoring: { requireFullscreen: true, blockMultipleScreens: true, disableCopyPaste: true, detectAiExtensions: true, maxViolations: 5 }
  });
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState<'coding' | 'mcq' | false>(false);
  const [pickerKey, setPickerKey] = useState(0);
  const { data: topicData } = useLoad(() => platformApi.questions.topics(), [], 'questions:topics');
  const topicList: string[] = (topicData as any)?.topics?.map((t: any) => t.topic) || [];
  useEffect(() => {
    if (!id) return;
    platformApi.assessments.get(id).then((d) => setA({ ...d, startAt: toLocalInput(d.startAt), endAt: toLocalInput(d.endAt) })).catch((e) => { notify(e.message, 'error'); onClose(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!a) return <Modal title="Assessment" wide onClose={() => onClose(false)}><Spinner /></Modal>;
  const set = (p: any) => setA({ ...a, ...p });
  const move = (i: number, d: number) => {
    const qs = [...a.questions];
    const j = i + d;
    if (j < 0 || j >= qs.length) return;
    [qs[i], qs[j]] = [qs[j], qs[i]];
    set({ questions: qs });
  };
  const total = a.questions.reduce((s: number, q: any) => s + Number(q.marks || 0), 0);

  const save = async (publish: boolean) => {
    setBusy(true);
    try {
      const body = {
        ...a,
        startAt: new Date(a.startAt).toISOString(),
        endAt: new Date(a.endAt).toISOString(),
        questions: a.questions.map((q: any) => ({ questionId: q.questionId, marks: Number(q.marks), type: q.type || 'coding' }))
      };
      const saved = id ? await platformApi.assessments.update(id, body) : await platformApi.assessments.create(body);
      if (publish) await platformApi.assessments.publish(saved._id);
      notify(publish ? 'Assessment published' : 'Draft saved', 'success');
      onClose(true);
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={id ? 'Edit assessment' : 'New assessment'} wide onClose={() => onClose(false)} footer={<>
      <span className="text-xs text-zinc-500 mr-auto">{a.questions.length} questions · {total} marks</span>
      <Btn variant="outline" loading={busy} onClick={() => save(false)}>Save draft</Btn>
      <Btn variant="success" loading={busy} onClick={() => save(true)} disabled={!a.questions.length}><Upload className="w-3.5 h-3.5" />Save & publish</Btn>
    </>}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="space-y-3">
          <Field label="Title"><TextInput value={a.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          <Field label="Description / instructions"><RichTextArea rows={3} value={a.description} onChange={(description) => set({ description })} /></Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Type"><Select value={a.type} onChange={(e) => set({ type: e.target.value })}><option value="test">Timed test</option><option value="assignment">Assignment</option></Select></Field>
            <Field label="Duration (minutes)" hint="Per attempt; capped at the end time"><TextInput type="number" min={1} value={a.durationMinutes} onChange={(e) => set({ durationMinutes: Number(e.target.value) })} /></Field>
            <Field label="Opens at"><DateTimeInput value={a.startAt} onChange={(startAt) => set({ startAt })} clearable={false} /></Field>
            <Field label="Closes at"><DateTimeInput value={a.endAt} min={a.startAt || null} onChange={(endAt) => set({ endAt })} clearable={false} /></Field>
            <Field label="Attempts allowed"><TextInput type="number" min={1} max={20} value={a.attemptsAllowed} onChange={(e) => set({ attemptsAllowed: Number(e.target.value) })} /></Field>
            <Field label="Negative marking (% of marks when 0 tests pass)"><TextInput type="number" min={0} max={100} value={a.negativeMarkingPercent} onChange={(e) => set({ negativeMarkingPercent: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Result release">
            <Select value={a.resultPolicy} onChange={(e) => set({ resultPolicy: e.target.value })}>
              <option value="immediate">Immediately after evaluation</option>
              <option value="after_close">After the assessment closes</option>
              <option value="manual">When I release them</option>
            </Select>
          </Field>
          <div className="flex flex-wrap gap-4 text-sm text-zinc-300">
            <label className="flex items-center gap-2"><input type="checkbox" checked={a.randomizeOrder} onChange={(e) => set({ randomizeOrder: e.target.checked })} />Randomize question order</label>
            <label className="flex items-center gap-2"><input type="checkbox" checked={a.aiAssistAllowed} onChange={(e) => set({ aiAssistAllowed: e.target.checked })} />Allow AI tutor during attempt</label>
          </div>
          <Field label="Allowed languages"><CheckList options={ALL_LANGS} value={a.allowedLanguages} onChange={(allowedLanguages) => set({ allowedLanguages })} /></Field>
          <Card title="Proctoring (exam mode)">
            {(() => {
              const p = { requireFullscreen: true, blockMultipleScreens: true, disableCopyPaste: true, detectAiExtensions: true, maxViolations: 5, ...(a.proctoring || {}) };
              const setP = (patch: any) => set({ proctoring: { ...p, ...patch } });
              return (
                <div className="space-y-2 text-sm text-zinc-300">
                  <label className="flex items-center gap-2"><input type="checkbox" checked={p.requireFullscreen} onChange={(e) => setP({ requireFullscreen: e.target.checked })} />Require full screen (leaving it counts as malpractice)</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={p.blockMultipleScreens} onChange={(e) => setP({ blockMultipleScreens: e.target.checked })} />Block multiple monitors</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={p.detectAiExtensions} onChange={(e) => setP({ detectAiExtensions: e.target.checked })} />Detect AI assistant browser extensions</label>
                  <label className="flex items-center gap-2"><input type="checkbox" checked={p.disableCopyPaste} onChange={(e) => setP({ disableCopyPaste: e.target.checked })} />Disable copy, paste, drag-and-drop and right-click</label>
                  <Field label="Auto-submit after this many malpractice events" hint="Tab/window switches, leaving full screen, extra monitors and AI extensions count. 0 = only record them.">
                    <TextInput type="number" min={0} max={100} value={p.maxViolations} onChange={(e) => setP({ maxViolations: Number(e.target.value) })} className="!w-28" />
                  </Field>
                  <p className="text-[11px] text-zinc-500">Camera and microphone monitoring will be added later.</p>
                </div>
              );
            })()}
          </Card>
          <Card title="Audience"><AudiencePicker value={a.audience} onChange={(audience) => set({ audience: { ...a.audience, ...audience } })} college={user.college} user={user} /></Card>
        </div>
        <div className="space-y-3">
          <Card title={`Questions (${a.questions.length})`}>
            {a.questions.length === 0 ? <div className="text-xs text-zinc-500">Add questions from the bank below.</div> : (
              <div className="space-y-1.5">
                {a.questions.map((q: any, i: number) => (
                  <div key={q.questionId} className="flex items-center gap-2 border border-zinc-800 rounded-lg px-2 py-1.5">
                    <span className="text-xs text-zinc-500 w-5">{i + 1}.</span>
                    <span className="flex-1 text-sm text-white truncate">{q.title}</span>
                    <Badge tone={q.type === 'mcq' ? 'sky' : 'violet'}>{q.type === 'mcq' ? 'MCQ' : 'Coding'}</Badge>
                    <Badge tone={q.scope}>{q.scope}</Badge>
                    <TextInput type="number" min={0} value={q.marks} onChange={(e) => set({ questions: a.questions.map((x: any, j: number) => (j === i ? { ...x, marks: e.target.value } : x)) })} className="!w-20 !py-1 !text-xs" />
                    <button onClick={() => move(i, -1)} className="text-zinc-500 hover:text-white"><ArrowUp className="w-3.5 h-3.5" /></button>
                    <button onClick={() => move(i, 1)} className="text-zinc-500 hover:text-white"><ArrowDown className="w-3.5 h-3.5" /></button>
                    <button onClick={() => set({ questions: a.questions.filter((_: any, j: number) => j !== i) })} className="text-zinc-500 hover:text-red-400"><X className="w-3.5 h-3.5" /></button>
                  </div>
                ))}
              </div>
            )}
          </Card>
          <Card title="Add from question bank" actions={
            <div className="flex gap-2">
              <Btn size="sm" variant="outline" onClick={() => setCreating('mcq')}><Plus className="w-3 h-3" />New MCQ</Btn>
              <Btn size="sm" onClick={() => setCreating('coding')}><Plus className="w-3 h-3" />New coding question</Btn>
            </div>
          }>
            <QuestionPicker key={pickerKey} selected={a.questions.map((q: any) => String(q.questionId))}
              onAdd={(q) => set({ questions: [...a.questions, { questionId: q.id, title: q.title, topic: q.topic, difficulty: q.difficulty, scope: q.scope, type: q.type || 'coding', marks: marksFor(q.difficulty) }] })} />
          </Card>
        </div>
      </div>
      {creating === 'coding' && (
        <QuestionEditor id={null} forAssessment topics={topicList.length ? topicList : ['Arrays']} notify={notify}
          onClose={(_changed, saved) => {
            setCreating(false);
            setPickerKey((k) => k + 1);
            if (saved) setA((cur: any) => cur.questions.some((x: any) => String(x.questionId) === saved.id) ? cur : {
              ...cur,
              questions: [...cur.questions, { questionId: saved.id, title: saved.title, topic: saved.topic, difficulty: saved.difficulty, scope: 'college', type: saved.type || 'coding', marks: marksFor(saved.difficulty) }]
            });
          }} />
      )}
      {creating === 'mcq' && (
        <MCQEditor id={null} forAssessment topics={topicList.length ? topicList : ['Arrays']} notify={notify}
          onClose={(_changed, saved) => {
            setCreating(false);
            setPickerKey((k) => k + 1);
            if (saved) setA((cur: any) => cur.questions.some((x: any) => String(x.questionId) === saved.id) ? cur : {
              ...cur,
              questions: [...cur.questions, { questionId: saved.id, title: saved.title, topic: saved.topic, difficulty: saved.difficulty, scope: 'college', type: 'mcq', marks: marksFor(saved.difficulty) }]
            });
          }} />
      )}
    </Modal>
  );
};

const COUNTED = ['tab_hidden', 'window_blur', 'fullscreen_exit', 'multiple_screens', 'ai_extension', 'devtools_open'];
const ACTIVITY_LABEL: Record<string, string> = {
  tab_hidden: 'Switched tab', window_blur: 'Switched window / app', fullscreen_exit: 'Left full screen', multiple_screens: 'Extra monitor',
  ai_extension: 'AI extension detected', devtools_open: 'Developer tools opened', copy_blocked: 'Copy blocked', paste_blocked: 'Paste blocked', cut_blocked: 'Cut blocked',
  context_menu_blocked: 'Right-click blocked', devtools_blocked: 'Dev tools shortcut blocked', screenshot_key: 'Print Screen pressed', drop_blocked: 'Drop blocked'
};
const activityText = (s: Record<string, number> = {}) => COUNTED.filter((k) => s[k]).map((k) => `${s[k]}× ${ACTIVITY_LABEL[k].toLowerCase()}`).join(', ');

const AssessmentResults: React.FC<{ assessment: any; notify: Notify; onClose: () => void }> = ({ assessment, notify, onClose }) => {
  const [tab, setTab] = useState('overview');
  const analytics = useLoad(() => platformApi.assessments.analytics(assessment._id), [assessment._id]);
  const attempts = useLoad(() => platformApi.assessments.attempts(assessment._id), [assessment._id]);
  const [viewing, setViewing] = useState<any>(null);
  const an: any = analytics.data;
  const rows: any[] = (attempts.data as any[]) || [];

  const release = async () => {
    try { await platformApi.assessments.releaseResults(assessment._id); notify('Results released to students', 'success'); } catch (e: any) { notify(e.message, 'error'); }
  };
  const exportCsv = () => downloadCsv(`${assessment.title}-results.csv`, [
    ['Name', 'Email', 'Department', 'Batch', 'Roll', 'Attempt', 'Status', 'Score', 'Max', 'Submitted', 'Malpractice', 'Terminated', 'Tab switches', 'Window switches', 'Fullscreen exits', 'Copy/paste attempts'],
    ...rows.map((r) => {
      const s = r.activitySummary || {};
      return [r.student?.name, r.student?.email, r.student?.department, r.student?.batch, r.student?.rollNumber, r.attemptNo, r.status, r.score, r.maxScore,
        r.submittedAt ? new Date(r.submittedAt).toISOString() : '', r.violations, r.terminatedForMalpractice ? 'yes' : 'no',
        s.tab_hidden || 0, s.window_blur || 0, s.fullscreen_exit || 0, (s.copy_blocked || 0) + (s.paste_blocked || 0) + (s.cut_blocked || 0)];
    })
  ]);

  return (
    <Modal title={`Results — ${assessment.title}`} wide onClose={onClose} footer={<>
      <Btn variant="outline" onClick={exportCsv}><Download className="w-3.5 h-3.5" />Export CSV</Btn>
      {!assessment.resultsReleased && <Btn variant="success" onClick={release}>Release results</Btn>}
    </>}>
      <Tabs active={tab} onChange={setTab} tabs={[{ id: 'overview', label: 'Overview' }, { id: 'attempts', label: `Attempts (${rows.length})` }, { id: 'missing', label: `Not attempted (${an?.notAttempted?.length ?? '…'})` }]} />
      {tab === 'overview' && (analytics.loading ? <Spinner /> : an && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Stat label="Participation" value={`${an.attemptedStudents}/${an.eligibleStudents}`} sub={`${an.completionRate}% attempted`} tone="sky" />
            <Stat label="Average score" value={an.averageScore} sub={`out of ${an.totalMarks}`} tone="violet" />
            <Stat label="Highest" value={an.highestScore} tone="emerald" />
            <Stat label="Questions" value={an.perQuestion.length} tone="zinc" />
          </div>
          <Table head={['Question', 'Topic', 'Attempted', 'Fully solved', 'Avg marks']}>
            {an.perQuestion.map((q: any) => <tr key={q.questionId}><Td className="text-white">{q.title}</Td><Td>{q.topic}</Td><Td>{q.attempted}</Td><Td>{q.fullySolved}</Td><Td>{q.averageMarks}/{q.maxMarks}</Td></tr>)}
          </Table>
        </div>
      ))}
      {tab === 'attempts' && (attempts.loading ? <Spinner /> : rows.length === 0 ? <Empty>No attempts yet.</Empty> : (
        <Table head={['Student', 'Dept / Batch', 'Attempt', 'Status', 'Score', 'Malpractice', 'Submitted', '']}>
          {rows.map((r) => (
            <tr key={r.id}>
              <Td className="text-white">{r.student?.name}<div className="text-[11px] text-zinc-500">{r.student?.email}</div></Td>
              <Td className="text-xs">{r.student?.department || '—'} / {r.student?.batch || '—'}</Td>
              <Td>#{r.attemptNo}</Td>
              <Td><Badge tone={r.status === 'in_progress' ? 'live' : 'closed'}>{r.status}</Badge>{r.evaluationStatus !== 'done' && <Badge tone="pending" className="ml-1">{`eval ${r.evaluationStatus}`}</Badge>}{r.evaluationMode === 'ai-simulated' && <Badge tone="ai" className="ml-1">AI-simulated</Badge>}</Td>
              <Td className="font-semibold text-violet-300">{r.evaluationStatus === 'done' ? `${r.score}/${r.maxScore}` : '—'}</Td>
              <Td>
                <div className={cx('font-semibold', r.violations > 0 ? 'text-amber-400' : 'text-zinc-500')}>{r.violations}</div>
                {r.terminatedForMalpractice && <Badge tone="disabled">auto-submitted</Badge>}
                <div className="text-[10px] text-zinc-500 leading-tight">{activityText(r.activitySummary)}</div>
              </Td>
              <Td className="text-xs">{fmtDate(r.submittedAt)}</Td>
              <Td>
                <div className="flex gap-1">
                  <Btn size="sm" variant="ghost" onClick={async () => { try { setViewing(await platformApi.assessments.attemptDetail(assessment._id, r.id)); } catch (e: any) { notify(e.message, 'error'); } }}><Eye className="w-3.5 h-3.5" /></Btn>
                  {(r.evaluationStatus === 'failed' || r.evaluationStatus === 'done') && <Btn size="sm" variant="ghost" title="Re-evaluate" onClick={async () => { try { await platformApi.assessments.reevaluate(assessment._id, r.id); notify('Re-evaluation started', 'info'); setTimeout(attempts.reload, 3000); } catch (e: any) { notify(e.message, 'error'); } }}><RefreshCw className="w-3.5 h-3.5" /></Btn>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      ))}
      {tab === 'missing' && (analytics.loading ? <Spinner /> : !an?.notAttempted?.length ? <Empty>Everyone in the audience has attempted.</Empty> : (
        <Table head={['Name', 'Email', 'Dept', 'Batch', 'Roll']}>
          {an.notAttempted.map((s: any) => <tr key={s.id}><Td className="text-white">{s.name}</Td><Td>{s.email}</Td><Td>{s.department}</Td><Td>{s.batch}</Td><Td>{s.rollNumber}</Td></tr>)}
        </Table>
      ))}
      {viewing && (
        <Modal title={`${viewing.studentId?.name} — attempt #${viewing.attemptNo}`} wide onClose={() => setViewing(null)}>
          <div className="space-y-3">
            {viewing.answers.length === 0 ? <Empty>No saved answers.</Empty> : viewing.answers.map((ans: any) => {
              const res = viewing.results?.find((r: any) => String(r.questionId) === String(ans.questionId));
              const meta = an?.perQuestion?.find((q: any) => String(q.questionId) === String(ans.questionId));
              return (
                <div key={ans.questionId} className="border border-zinc-800 rounded-lg">
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-zinc-800 text-sm">
                    <span className="text-white flex-1">{meta?.title || 'Question'}</span>
                    <span className="text-xs text-zinc-500">{LANGUAGE_LABELS[ans.language]}</span>
                    {res && <><Badge tone={res.verdict === 'accepted' ? 'accepted' : 'wrong_answer'}>{res.verdict}</Badge><span className="text-xs text-zinc-400">{res.passed}/{res.total} · {res.marksAwarded}/{res.maxMarks}</span></>}
                  </div>
                  <pre className="p-3 text-xs font-mono text-zinc-200 overflow-x-auto max-h-72">{ans.code}</pre>
                </div>
              );
            })}
            <Card title={`Exam activity — ${viewing.violations || 0} malpractice event(s)${viewing.terminatedForMalpractice ? ' · auto-submitted' : ''}`}>
              {viewing.environment && (
                <div className="text-[11px] text-zinc-500 mb-2">
                  At start: full screen {viewing.environment.fullscreen ? 'on' : 'off'} · displays {viewing.environment.screenCheckSupported ? (viewing.environment.multipleScreens ? 'multiple' : 'one') : 'not checkable'} · {viewing.environment.screen} · {viewing.environment.userAgent?.slice(0, 80)}
                </div>
              )}
              {!viewing.activityLog?.length ? <div className="text-xs text-zinc-500">No events recorded.</div> : (
                <div className="max-h-48 overflow-y-auto space-y-0.5">
                  {viewing.activityLog.map((e: any, i: number) => (
                    <div key={i} className="flex gap-2 text-xs">
                      <span className="text-zinc-600 w-20">{new Date(e.at).toLocaleTimeString()}</span>
                      <span className={COUNTED.includes(e.type) ? 'text-amber-300' : 'text-zinc-400'}>{ACTIVITY_LABEL[e.type] || e.type}</span>
                      {e.detail && <span className="text-zinc-600">{e.detail}</span>}
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </Modal>
      )}
    </Modal>
  );
};

const Assessments: React.FC<{ user: any; notify: Notify; isMobile?: boolean }> = ({ user, notify, isMobile }) => {
  const { data, loading, reload } = useLoad(() => platformApi.assessments.manage(), [], 'lecturer:assessments');
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [results, setResults] = useState<any>(null);
  const act = async (fn: () => Promise<any>, msg: string) => { try { await fn(); notify(msg, 'success'); reload(); } catch (e: any) { notify(e.message, 'error'); } };
  const list = (data as any[]) || [];
  return (
    <div>
      {isMobile ? (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-800/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
          <Monitor className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <span>Creating or editing assessments requires a desktop or laptop computer. You can view assessments and student results here.</span>
        </div>
      ) : (
        <div className="flex justify-end mb-3"><Btn onClick={() => setEditing(null)}><Plus className="w-3.5 h-3.5" />New assessment</Btn></div>
      )}
      {loading ? <Spinner /> : list.length === 0 ? <Empty>No assessments yet. Build one from the global bank and your college questions.</Empty> : (
        <Table head={['Title', 'Phase', 'Window', 'Duration', 'Questions', 'Students', '']}>
          {list.map((a) => (
            <tr key={a._id}>
              <Td className="text-white">{a.title}<div className="text-[11px] text-zinc-500">{[...(a.audience?.departments || []), ...(a.audience?.batches || [])].join(', ') || 'Whole college'} · results {a.resultPolicy.replace('_', ' ')}</div></Td>
              <Td><Badge>{a.phase}</Badge></Td>
              <Td className="text-xs whitespace-nowrap">{fmtDate(a.startAt)}<br />→ {fmtDate(a.endAt)}</Td>
              <Td className="whitespace-nowrap">{a.durationMinutes} min</Td>
              <Td className="whitespace-nowrap">{a.questions.length} · {a.totalMarks} marks</Td>
              <Td>{a.studentCount}</Td>
              <Td>
                <div className="flex gap-1 justify-end">
                  {a.status === 'draft' && !isMobile && <>
                    <Btn size="sm" variant="ghost" onClick={() => setEditing(a._id)}><Pencil className="w-3.5 h-3.5" /></Btn>
                    <Btn size="sm" variant="success" onClick={() => act(() => platformApi.assessments.publish(a._id), 'Published')}><Upload className="w-3.5 h-3.5" />Publish</Btn>
                    <Btn size="sm" variant="ghost" onClick={() => { if (confirm('Delete this draft?')) act(() => platformApi.assessments.remove(a._id), 'Deleted'); }}><Trash2 className="w-3.5 h-3.5" /></Btn>
                  </>}
                  {a.status !== 'draft' && <>
                    <Btn size="sm" variant="outline" onClick={() => setResults(a)}><BarChart3 className="w-3.5 h-3.5" />Results</Btn>
                    {a.attemptCount === 0 && !isMobile && <Btn size="sm" variant="ghost" onClick={() => act(() => platformApi.assessments.unpublish(a._id), 'Moved back to draft')}>Unpublish</Btn>}
                  </>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {editing !== undefined && <AssessmentEditor id={editing} user={user} notify={notify} onClose={(changed) => { setEditing(undefined); if (changed) reload(); }} />}
      {results && <AssessmentResults assessment={results} notify={notify} onClose={() => { setResults(null); reload(); }} />}
    </div>
  );
};

// ---------------- Materials ----------------

const MaterialEditor: React.FC<{ material: any; notify: Notify; onClose: (changed: boolean) => void }> = ({ material, notify, onClose }) => {
  const [m, setM] = useState<any>(material || { title: '', type: 'notes', topic: '', content: '', dueAt: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = { title: m.title, type: m.type, topic: m.topic, content: m.content, dueAt: m.dueAt ? new Date(m.dueAt).toISOString() : null };
      if (m._id) await platformApi.materials.update(m._id, body); else await platformApi.materials.create(body);
      notify('Saved as draft', 'success');
      onClose(true);
    } catch (e: any) { notify(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title={m._id ? 'Edit material' : 'New material'} wide onClose={() => onClose(false)} footer={<Btn loading={busy} onClick={save}>Save draft</Btn>}>
      {m.aiGenerated && <div className="text-xs text-fuchsia-300 mb-3">AI-generated draft — review for accuracy before approving.</div>}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 mb-3">
        <Field label="Title" className="sm:col-span-2"><TextInput value={m.title} onChange={(e) => setM({ ...m, title: e.target.value })} /></Field>
        <Field label="Type"><Select value={m.type} onChange={(e) => setM({ ...m, type: e.target.value })}><option value="notes">Notes</option><option value="quiz">Quiz</option><option value="revision">Revision sheet</option><option value="study_plan">Study plan</option><option value="assignment">Assignment</option></Select></Field>
        <Field label="Due (assignments)"><DateTimeInput value={m.dueAt ? toLocalInput(m.dueAt) : ''} onChange={(dueAt) => setM((p: any) => ({ ...p, dueAt }))} placeholder="No due date" /></Field>
      </div>
      <Field label="Topic"><TextInput value={m.topic} onChange={(e) => setM({ ...m, topic: e.target.value })} /></Field>
      <div className="mt-3">
        <Field label="Content" hint="Markdown. Paste, drop or insert images where they belong.">
          <RichTextArea rows={16} value={m.content} onChange={(content) => setM((p: any) => ({ ...p, content }))} />
        </Field>
      </div>
    </Modal>
  );
};

const Materials: React.FC<{ user: any; notify: Notify; isMobile?: boolean }> = ({ user, notify, isMobile }) => {
  const { data, loading, reload } = useLoad(() => platformApi.materials.list(true), [], 'lecturer:materials');
  const [editing, setEditing] = useState<any>(undefined);
  const [viewing, setViewing] = useState<any>(null);
  const [publishing, setPublishing] = useState<any>(null);
  const [audience, setAudience] = useState({ departments: [] as string[], batches: [] as string[] });
  const [gen, setGen] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const act = async (fn: () => Promise<any>, msg: string) => { try { await fn(); notify(msg, 'success'); reload(); } catch (e: any) { notify(e.message, 'error'); } };
  const list = (data as any[]) || [];
  return (
    <div>
      {!isMobile && (
        <div className="flex flex-wrap justify-end gap-2 mb-3">
          <Btn variant="outline" onClick={() => setGen({ topic: '', type: 'notes', instructions: '' })}><Sparkles className="w-3.5 h-3.5" />AI generate</Btn>
          <Btn onClick={() => setEditing(null)}><Plus className="w-3.5 h-3.5" />New material</Btn>
        </div>
      )}
      {loading ? <Spinner /> : list.length === 0 ? <Empty>No learning material yet.</Empty> : (
        <Table head={['Title', 'Type', 'Status', 'Audience', 'Updated', '']}>
          {list.map((m) => (
            <tr key={m._id}>
              <Td className="text-white">{m.title} {m.aiGenerated && <Badge tone="ai">AI</Badge>}</Td>
              <Td className="whitespace-nowrap">{m.type.replace('_', ' ')}</Td>
              <Td><Badge>{m.status}</Badge></Td>
              <Td className="text-xs">{m.status === 'published' ? ([...(m.audience?.departments || []), ...(m.audience?.batches || [])].join(', ') || 'Whole college') : '—'}</Td>
              <Td className="text-xs whitespace-nowrap">{fmtDate(m.updatedAt)}</Td>
              <Td>
                <div className="flex gap-1 justify-end">
                  <Btn size="sm" variant="ghost" title="Preview" onClick={() => setViewing(m)}><Eye className="w-3.5 h-3.5" /></Btn>
                  {!isMobile && <Btn size="sm" variant="ghost" onClick={() => setEditing(m)}><Pencil className="w-3.5 h-3.5" /></Btn>}
                  {m.status === 'draft' && <Btn size="sm" variant="outline" onClick={() => act(() => platformApi.materials.approve(m._id), 'Approved')}>Approve</Btn>}
                  {(m.status === 'approved' || m.status === 'published') && <Btn size="sm" variant="success" onClick={() => { setAudience({ departments: m.audience?.departments || [], batches: m.audience?.batches || [] }); setPublishing(m); }}><Upload className="w-3.5 h-3.5" />{m.status === 'published' ? 'Audience' : 'Publish'}</Btn>}
                  {m.status === 'published' && <Btn size="sm" variant="ghost" onClick={() => act(() => platformApi.materials.unpublish(m._id), 'Unpublished')}>Unpublish</Btn>}
                  {!isMobile && <Btn size="sm" variant="ghost" onClick={() => { if (confirm('Delete this material?')) act(() => platformApi.materials.remove(m._id), 'Deleted'); }}><Trash2 className="w-3.5 h-3.5" /></Btn>}
                </div>
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {viewing && <Modal title={viewing.title} wide onClose={() => setViewing(null)}><Markdown text={viewing.content} /></Modal>}
      {editing !== undefined && <MaterialEditor material={editing} notify={notify} onClose={(c) => { setEditing(undefined); if (c) reload(); }} />}
      {publishing && (
        <Modal title={`Publish "${publishing.title}"`} onClose={() => setPublishing(null)} footer={<Btn variant="success" onClick={() => act(() => platformApi.materials.publish(publishing._id, audience), 'Published').then(() => setPublishing(null))}>Publish</Btn>}>
          <AudiencePicker value={audience} onChange={setAudience} college={user.college} user={user} />
        </Modal>
      )}
      {gen && (
        <Modal title="Generate learning material with AI" onClose={() => setGen(null)} footer={<Btn loading={busy} onClick={async () => {
          setBusy(true);
          try { const m = await platformApi.materials.generate(gen); notify('Draft created. Review it before publishing.', 'success'); setGen(null); reload(); setEditing(m); }
          catch (e: any) { notify(e.message, 'error'); } finally { setBusy(false); }
        }}><Sparkles className="w-3.5 h-3.5" />Generate draft</Btn>}>
          <div className="space-y-3">
            <Field label="Topic"><TextInput value={gen.topic} onChange={(e) => setGen({ ...gen, topic: e.target.value })} placeholder="e.g. Sliding window technique" /></Field>
            <Field label="Type"><Select value={gen.type} onChange={(e) => setGen({ ...gen, type: e.target.value })}><option value="notes">Lecture notes</option><option value="quiz">Quiz</option><option value="revision">Revision sheet</option><option value="study_plan">Study plan</option><option value="assignment">Lab assignment</option></Select></Field>
            <Field label="Instructions (optional)"><TextArea rows={3} value={gen.instructions} onChange={(e) => setGen({ ...gen, instructions: e.target.value })} className="!font-sans !text-sm" /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
};

// ---------------- Dashboard ----------------

const Dashboard: React.FC<{ go: (s: LecturerSection) => void; userId: string }> = ({ go, userId }) => {
  const qs = useLoad(() => platformApi.questions.manage({ scope: 'mine' }), [], 'lecturer:questions:mine');
  const as = useLoad(() => platformApi.assessments.manage(), [], 'lecturer:assessments');
  const ms = useLoad(() => platformApi.materials.list(true), [], 'lecturer:materials');
  if (qs.loading || as.loading) return <Spinner />;
  const questions = (qs.data as any[]) || [];
  const assessments = (as.data as any[]) || [];
  const materials = (ms.data as any[]) || [];
  const count = (s: string) => questions.filter((q) => q.status === s).length;
  const live = assessments.filter((a) => a.phase === 'live');
  const upcoming = assessments.filter((a) => a.phase === 'scheduled');
  const recentClosed = assessments.filter((a) => a.phase === 'closed' || a.phase === 'evaluated');
  const widgets: Widget[] = [
    {
      id: 'stats', title: 'Overview', span: 3, bare: true,
      render: () => (
        <AutoGrid min={190}>
          <Stat label="Drafts to review" value={count('draft')} sub={`${questions.filter((q) => q.aiGenerated && q.status === 'draft').length} AI-generated`} tone="amber" />
          <Stat label="Published questions" value={count('published')} tone="emerald" />
          <Stat label="Live assessments" value={live.length} tone="sky" />
          <Stat label="Scheduled" value={upcoming.length} tone="violet" />
          <Stat label="Material drafts" value={materials.filter((m) => m.status === 'draft').length} sub={`${materials.filter((m) => m.status === 'published').length} published`} tone="zinc" />
        </AutoGrid>
      )
    },
    {
      id: 'upcoming', span: 2, title: 'Live & upcoming assessments',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('assessments')}>Manage</Btn>,
      render: () => (
        <ShowMore items={[...live, ...upcoming]} initial={6} empty={<Empty>Nothing scheduled.</Empty>} render={(a: any) => (
          <div key={a._id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm"><Badge>{a.phase}</Badge><span className="flex-1 min-w-[8rem] text-white truncate">{a.title}</span><span className="text-xs text-zinc-500">{fmtDate(a.startAt)} · {a.studentCount} started</span></div>
        )} />
      )
    },
    {
      id: 'drafts', span: 1, title: 'Drafts waiting for review',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('questions')}>Open bank</Btn>,
      render: () => (
        <ShowMore items={questions.filter((q) => q.status === 'draft')} initial={6} empty={<Empty>No drafts.</Empty>} render={(q: any) => (
          <div key={q.id} className="flex items-center gap-2 py-1.5 text-sm"><span className="flex-1 text-white truncate">{q.title}</span>{q.aiGenerated && <Badge tone="ai">AI</Badge>}<Badge>{q.difficulty}</Badge></div>
        )} />
      )
    },
    {
      id: 'closed', span: 2, title: 'Recently closed assessments',
      render: () => (
        <ShowMore items={recentClosed} initial={5} empty={<Empty>No closed assessments yet.</Empty>} render={(a: any) => (
          <div key={a._id} className="flex flex-wrap items-center gap-2 py-1.5 text-sm"><Badge>{a.phase}</Badge><span className="flex-1 min-w-[8rem] text-white truncate">{a.title}</span><span className="text-xs text-zinc-500">{a.studentCount} students · results {a.resultsReleased ? 'released' : 'not released'}</span></div>
        )} />
      )
    },
    {
      id: 'materials', span: 1, title: 'My learning material',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('materials')}>Open</Btn>,
      render: () => (
        <ShowMore items={materials} initial={5} empty={<Empty>No material yet.</Empty>} render={(m: any) => (
          <div key={m._id} className="flex items-center gap-2 py-1.5 text-sm"><span className="flex-1 text-white truncate">{m.title}</span><Badge>{m.status}</Badge></div>
        )} />
      )
    }
  ];
  return <DashboardGrid storageKey={`lecturer:${userId}`} widgets={widgets} />;
};

export const LecturerWorkspace: React.FC<{ section: LecturerSection; setSection: (s: LecturerSection) => void; user: any; notify: Notify }> = ({ section, setSection, user, notify }) => {
  const isMobile = useIsMobileDevice();
  const titles: Record<LecturerSection, [string, string]> = {
    dashboard: [`Welcome, ${user.name}`, `${user.college?.name || ''}${user.assignedDepartments?.length ? ` · ${user.assignedDepartments.join(', ')}` : ''}`],
    questions: ['Question Bank', 'Create questions or generate drafts with AI. Nothing reaches students until you approve and publish it.'],
    assessments: ['Assessments', 'Timed tests and assignments with server-controlled timing and automatic evaluation.'],
    materials: ['Learning Material', 'Notes, quizzes, revision sheets and study plans for your students.'],
    leaderboard: ['Leaderboards', 'College and global rankings.']
  };
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <PageHeader title={titles[section][0]} subtitle={titles[section][1]} />
      {section === 'dashboard' && <Dashboard go={setSection} userId={String(user.id)} />}
      {section === 'questions' && (isMobile ? (
        <DesktopOnlyGate
          feature="Question Bank & Authoring"
          description="Creating, editing, previewing, and bulk-importing coding or MCQ questions requires a desktop or laptop computer."
          availableHint="On mobile, you can still view your dashboard, assessment results, learning materials, and leaderboards."
          onBack={() => setSection('dashboard')}
        />
      ) : <QuestionManager user={user} notify={notify} />)}
      {section === 'assessments' && <Assessments user={user} notify={notify} isMobile={isMobile} />}
      {section === 'materials' && <Materials user={user} notify={notify} isMobile={isMobile} />}
      {section === 'leaderboard' && <LeaderboardPanel user={user} notify={notify} />}
    </div>
  );
};
