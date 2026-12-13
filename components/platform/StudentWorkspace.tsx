import React, { useState } from 'react';
import { Trophy, BookOpen, Clock, Target, Flame, ChevronRight, Monitor } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { Badge, Btn, Card, DesktopOnlyGate, Empty, Markdown, Modal, Notify, PageHeader, Spinner, Stat, Table, Td, Tabs, cx, fmtDate, useLoad } from './ui';
import { PracticeSolver, QuestionList } from './coding';
import { AssessmentRunner } from './AssessmentRunner';
import { AssessmentGate, useIsMobileDevice } from './proctoring';
import { LeaderboardPanel } from './shared';
import { GlobalBank } from './GlobalBank';
import { AutoGrid, DashboardGrid, ShowMore, Widget } from './DashboardGrid';

export type StudentSection = 'dashboard' | 'practice' | 'college' | 'assessments' | 'materials' | 'progress' | 'leaderboard';

// Auto-fills as many columns as fit, so it adapts to the card width and to more topics.
const TopicGrid: React.FC<{ topics: any[]; onPick: (t: string) => void }> = ({ topics, onPick }) => (
  <div className="grid gap-2" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(135px, 1fr))' }}>
    {topics.map((t) => {
      const pct = t.total ? Math.round((t.solved / t.total) * 100) : 0;
      return (
        <button key={t.topic} onClick={() => onPick(t.topic)} className="text-left bg-zinc-950 border border-zinc-800 hover:border-violet-600/60 rounded-xl p-3">
          <div className="text-xs font-semibold text-white truncate">{t.topic}</div>
          <div className="text-[11px] text-zinc-500 mt-0.5">{t.solved}/{t.total} solved</div>
          <div className="h-1 bg-zinc-800 rounded mt-2"><div className="h-1 bg-violet-500 rounded" style={{ width: `${pct}%` }} /></div>
        </button>
      );
    })}
  </div>
);

const Dashboard: React.FC<{ go: (s: StudentSection, arg?: string) => void; hasCollege: boolean; userId: string }> = ({ go, hasCollege, userId }) => {
  const { data, loading, error } = useLoad(() => platformApi.student.dashboard(), [], 'student:dashboard');
  if (loading) return <Spinner />;
  if (error || !data) return <Empty>{error}</Empty>;
  const d: any = data;
  const widgets: Widget[] = [
    {
      id: 'stats', title: 'Overview', span: 3, bare: true,
      render: () => (
        <AutoGrid min={190}>
          <Stat label="Solved" value={d.solvedCount} sub={`${d.attemptedCount} attempted`} tone="emerald" />
          <Stat label="Points" value={d.points} tone="violet" />
          <Stat label="Easy / Medium / Hard" value={`${d.byDifficulty.Easy || 0} / ${d.byDifficulty.Medium || 0} / ${d.byDifficulty.Hard || 0}`} tone="sky" />
          <Stat label="Upcoming tests" value={d.upcomingAssessments.length} tone="amber" />
        </AutoGrid>
      )
    },
    {
      id: 'assessments', span: 2, title: <span className="flex items-center gap-2"><Clock className="w-4 h-4 text-amber-400" />Upcoming & live assessments</span>,
      actions: hasCollege ? <Btn size="sm" variant="ghost" onClick={() => go('assessments')}>View all</Btn> : undefined,
      render: () => !hasCollege ? <Empty>Assessments are available once you join a college.</Empty> : (
        <div className="space-y-2">
          <ShowMore items={d.upcomingAssessments} initial={4} empty={<Empty>No upcoming assessments.</Empty>} render={(a: any) => (
            <button key={a.id} onClick={() => go('assessments')} className="w-full flex flex-wrap items-center gap-x-3 gap-y-1 border border-zinc-800 hover:border-zinc-600 rounded-lg px-3 py-2 text-left">
              <Badge>{a.phase}</Badge>
              <span className="flex-1 min-w-[8rem] text-sm text-white truncate">{a.title}</span>
              <span className="text-xs text-zinc-500">{fmtDate(a.startAt)} · {a.durationMinutes} min</span>
              <ChevronRight className="w-4 h-4 text-zinc-600" />
            </button>
          )} />
        </div>
      )
    },
    {
      id: 'recommended', span: 1, title: <span className="flex items-center gap-2"><Target className="w-4 h-4 text-violet-400" />Recommended next</span>,
      render: () => (
        <div className="space-y-2">
          <ShowMore items={d.recommendations} initial={5} empty={<Empty>You're all caught up.</Empty>} render={(q: any) => (
            <button key={q.id} onClick={() => go('practice', q.id)} className="w-full flex items-center gap-2 border border-zinc-800 hover:border-zinc-600 rounded-lg px-3 py-2 text-left">
              <span className="flex-1 text-sm text-white truncate">{q.title}</span><Badge>{q.difficulty}</Badge>
            </button>
          )} />
          {d.recommendations.length > 0 && <div className="text-[11px] text-zinc-500">Picked from your weakest topic.</div>}
        </div>
      )
    },
    {
      id: 'topics', span: 3, title: 'Topic progress (NextGen DSA bank)',
      render: () => <TopicGrid topics={d.topics} onPick={(t) => go('practice', `topic:${t}`)} />
    },
    {
      id: 'activity', span: 2, title: 'Recent activity',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('progress')}>My progress</Btn>,
      render: () => (
        <div className="space-y-1.5">
          <ShowMore items={d.recentSubmissions} initial={5} empty={<Empty>No submissions yet. Start with any topic.</Empty>} render={(s: any) => (
            <div key={s._id} className="flex items-center gap-2 text-sm">
              <Badge tone={s.verdict === 'accepted' ? 'accepted' : 'wrong_answer'}>{s.verdict}</Badge>
              <span className="flex-1 truncate text-zinc-300">{s.questionId?.title || 'Question'}</span>
              {s.assessmentId && <Badge tone="evaluated">test</Badge>}
              <span className="text-xs text-zinc-600 whitespace-nowrap">{fmtDate(s.createdAt)}</span>
            </div>
          )} />
        </div>
      )
    },
    {
      id: 'materials', span: 1, title: <span className="flex items-center gap-2"><BookOpen className="w-4 h-4 text-sky-400" />New learning material</span>,
      render: () => (
        <div className="space-y-1.5">
          <ShowMore items={hasCollege ? d.newMaterials : []} initial={4} empty={<Empty>No new material from your lecturers.</Empty>} render={(m: any) => (
            <button key={m._id} onClick={() => go('materials')} className="w-full flex flex-wrap items-center gap-2 text-left text-sm border border-zinc-800 rounded-lg px-3 py-2 hover:border-zinc-600">
              <Badge tone="college">{m.type.replace('_', ' ')}</Badge><span className="flex-1 min-w-[6rem] truncate text-white">{m.title}</span>
              {m.dueAt && <span className="text-xs text-amber-400">due {fmtDate(m.dueAt)}</span>}
            </button>
          )} />
        </div>
      )
    }
  ];
  return <DashboardGrid storageKey={`student:${userId}`} widgets={widgets} />;
};

// Starting or resuming always goes through the exam check screen (full screen, displays, extensions).
const Assessments: React.FC<{ onStart: (assessment: any) => void; notify: Notify; isMobile?: boolean }> = ({ onStart, notify, isMobile }) => {
  const { data, loading, error } = useLoad(() => platformApi.assessments.available(), [], 'student:assessments');
  const [starting] = useState('');
  const [board, setBoard] = useState<any>(null);
  const start = (a: any) => onStart(a);
  if (loading) return <Spinner />;
  if (error) return <Empty>{error}</Empty>;
  const list = (data as any[]) || [];
  if (!list.length) return <Empty>No assessments have been assigned to you.</Empty>;
  return (
    <>
      {isMobile && (
        <div className="mb-3 flex items-center gap-2 rounded-xl border border-amber-800/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
          <Monitor className="w-4 h-4 text-amber-400 flex-shrink-0" />
          <span>Assessments can only be started on a desktop or laptop computer. You can view your schedule, scores, and rankings here.</span>
        </div>
      )}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {list.map((a) => (
          <div key={a.id} className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
            <div className="flex items-start gap-2">
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-white">{a.title}</div>
                {a.description && <div className="mt-0.5 max-h-56 overflow-y-auto"><Markdown text={a.description} className="!text-xs !text-zinc-400" /></div>}
              </div>
              <Badge>{a.phase}</Badge>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-zinc-400 mt-3">
              <div>Opens: {fmtDate(a.startAt)}</div><div>Closes: {fmtDate(a.endAt)}</div>
              <div>Duration: {a.durationMinutes} min</div><div>{a.questionCount} questions · {a.totalMarks} marks</div>
              <div>Attempts: {a.attemptsUsed}/{a.attemptsAllowed}</div><div>AI help: {a.aiAssistAllowed ? 'allowed' : 'disabled'}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2 mt-3">
              {a.activeAttemptId ? <Btn onClick={() => onStart(a)}>Resume</Btn> :
                a.phase === 'live' && a.attemptsUsed < a.attemptsAllowed ? <Btn loading={starting === a.id} onClick={() => start(a)}>Start{a.attemptsUsed ? ' new attempt' : ''}</Btn> : null}
              {a.bestScore !== null && a.bestScore !== undefined && <span className="text-sm text-violet-300 font-semibold">Best score: {a.bestScore}/{a.totalMarks}</span>}
              {a.resultsVisible && a.attemptsUsed > 0 && <Btn variant="outline" size="sm" onClick={async () => {
                try { setBoard(await platformApi.leaderboard.assessment(a.id)); } catch (e: any) { notify(e.message, 'error'); }
              }}><Trophy className="w-3.5 h-3.5" />Rankings</Btn>}
              {a.phase === 'scheduled' && <span className="text-xs text-sky-400">Starts {fmtDate(a.startAt)}</span>}
            </div>
          </div>
        ))}
      </div>
      {board && (
        <Modal title={`Rankings — ${board.title}`} onClose={() => setBoard(null)}>
          <Table head={['#', 'Student', 'Score']}>
            {board.rows.map((r: any) => (
              <tr key={r.studentId} className={cx(r.isMe && 'bg-violet-950/40')}><Td>{r.rank}</Td><Td>{r.name}</Td><Td>{r.score}/{r.maxScore}</Td></tr>
            ))}
          </Table>
        </Modal>
      )}
    </>
  );
};

const Materials: React.FC = () => {
  const { data, loading, error } = useLoad(() => platformApi.materials.list(), [], 'student:materials');
  const [open, setOpen] = useState<any>(null);
  if (loading) return <Spinner />;
  if (error) return <Empty>{error}</Empty>;
  const list = (data as any[]) || [];
  if (!list.length) return <Empty>No learning material has been published for you yet.</Empty>;
  return (
    <>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {list.map((m) => (
          <button key={m._id} onClick={() => setOpen(m)} className="text-left bg-zinc-950 border border-zinc-800 hover:border-zinc-600 rounded-xl p-4">
            <div className="flex items-center gap-2"><Badge tone="college">{m.type.replace('_', ' ')}</Badge>{m.topic && <span className="text-xs text-zinc-500">{m.topic}</span>}</div>
            <div className="font-semibold text-white mt-2">{m.title}</div>
            <div className="text-xs text-zinc-500 mt-1">By {m.createdBy?.name || 'Lecturer'} · {fmtDate(m.publishedAt)}</div>
            {m.dueAt && <div className="text-xs text-amber-400 mt-1">Due {fmtDate(m.dueAt)}</div>}
          </button>
        ))}
      </div>
      {open && <Modal title={open.title} wide onClose={() => setOpen(null)}><Markdown text={open.content} /></Modal>}
    </>
  );
};

const Progress: React.FC<{ onOpen: (id: string) => void }> = ({ onOpen }) => {
  const { data, loading, error } = useLoad(() => platformApi.student.progress(), [], 'student:progress');
  const [tab, setTab] = useState('topics');
  if (loading) return <Spinner />;
  if (error || !data) return <Empty>{error}</Empty>;
  const d: any = data;
  return (
    <div>
      <Tabs active={tab} onChange={setTab} tabs={[{ id: 'topics', label: 'Topics' }, { id: 'questions', label: `Questions (${d.questions.length})` }, { id: 'bookmarks', label: `Bookmarks (${d.bookmarks.length})` }, { id: 'tests', label: `Assessment results (${d.assessments.length})` }]} />
      {tab === 'topics' && (
        <Table head={['Topic', 'Solved', 'Available', 'Progress']}>
          {d.topics.map((t: any) => {
            const pct = t.total ? Math.round((t.solved / t.total) * 100) : 0;
            return <tr key={t.topic}><Td>{t.topic}</Td><Td>{t.solved}</Td><Td>{t.total}</Td><Td><div className="w-24 sm:w-40 h-1.5 bg-zinc-800 rounded mt-1.5"><div className="h-1.5 bg-violet-500 rounded" style={{ width: `${pct}%` }} /></div></Td></tr>;
          })}
        </Table>
      )}
      {tab === 'questions' && (d.questions.length === 0 ? <Empty>No attempts yet.</Empty> : (
        <Table head={['Question', 'Topic', 'Level', 'Status', 'Attempts', 'Solved on']}>
          {d.questions.map((p: any) => (
            <tr key={p.questionId} className="hover:bg-zinc-900/50 cursor-pointer" onClick={() => onOpen(p.questionId)}>
              <Td className="text-white">{p.title}</Td><Td>{p.topic}</Td><Td><Badge>{p.difficulty}</Badge></Td><Td><Badge>{p.status}</Badge></Td><Td>{p.attempts}</Td><Td>{fmtDate(p.acceptedAt)}</Td>
            </tr>
          ))}
        </Table>
      ))}
      {tab === 'bookmarks' && (d.bookmarks.length === 0 ? <Empty>No bookmarks.</Empty> : (
        <div className="space-y-1.5">{d.bookmarks.map((b: any) => (
          <button key={b.questionId} onClick={() => onOpen(b.questionId)} className="w-full flex items-center gap-2 border border-zinc-800 rounded-lg px-3 py-2 text-left hover:border-zinc-600">
            <span className="flex-1 text-sm text-white">{b.title}</span><span className="text-xs text-zinc-500">{b.topic}</span><Badge>{b.difficulty}</Badge>
          </button>
        ))}</div>
      ))}
      {tab === 'tests' && (d.assessments.length === 0 ? <Empty>No released results yet.</Empty> : (
        <Table head={['Assessment', 'Attempt', 'Score', 'Submitted']}>
          {d.assessments.map((a: any) => <tr key={`${a.assessmentId}-${a.attemptNo}`}><Td className="text-white">{a.title}</Td><Td>#{a.attemptNo}</Td><Td>{a.score}/{a.maxScore}</Td><Td>{fmtDate(a.submittedAt)}</Td></tr>)}
        </Table>
      ))}
    </div>
  );
};

export const StudentWorkspace: React.FC<{ section: StudentSection; setSection: (s: StudentSection) => void; user: any; notify: Notify }> = ({ section, setSection, user, notify }) => {
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);
  const [topicFilter, setTopicFilter] = useState('');
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [practiceTab, setPracticeTab] = useState<'global' | 'bookmarked'>('global');
  const [gate, setGate] = useState<any>(null);
  const hasCollege = Boolean(user.college);
  const isMobile = useIsMobileDevice();

  const go = (s: StudentSection, arg?: string) => {
    setOpenQuestion(null);
    if (arg?.startsWith('topic:')) { setTopicFilter(arg.slice(6)); setSection(s); return; }
    setSection(s);
    if (arg) setOpenQuestion(arg);
  };

  if (attemptId) return <AssessmentRunner attemptId={attemptId} notify={notify} onExit={() => { setAttemptId(null); setSection('assessments'); }} />;
  if (gate) return <AssessmentGate assessment={gate} notify={notify} onCancel={() => setGate(null)} onStarted={(id) => { setGate(null); setAttemptId(id); }} />;
  if (openQuestion) {
    if (isMobile) {
      return (
        <div className="p-4 sm:p-6 max-w-7xl mx-auto">
          <DesktopOnlyGate
            feature="Coding Problem Solver"
            description="Solving coding questions uses the full code editor and test runner, which are only available on a desktop or laptop computer."
            onBack={() => setOpenQuestion(null)}
            backLabel="Back"
          />
        </div>
      );
    }
    return <PracticeSolver questionId={openQuestion} notify={notify} onBack={() => setOpenQuestion(null)} />;
  }

  const titles: Record<StudentSection, [string, string]> = {
    dashboard: [`Hi ${user.name.split(' ')[0]}`, hasCollege ? `${user.college.name}${user.department ? ` · ${user.department}` : ''}${user.batch ? ` · ${user.batch}` : ''}` : 'Independent learner: global practice and leaderboard'],
    practice: ['DSA Practice', 'NextGen questions and every Codeforces problem, topic by topic from easy to hard.'],
    college: ['College Questions', 'Questions your lecturers published for your class.'],
    assessments: ['Assessments', 'Timed tests and assignments from your lecturers. The timer is controlled by the server.'],
    materials: ['Learning Material', 'Notes, quizzes and study plans published by your lecturers.'],
    progress: ['My Progress', 'Solved questions, attempts, bookmarks and results.'],
    leaderboard: ['Leaderboards', 'Global ranks use only the shared NextGen bank. College ranks include college questions and tests.']
  };

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <PageHeader title={titles[section][0]} subtitle={titles[section][1]}
        actions={section === 'dashboard' ? <span className="flex items-center gap-1 text-amber-400 text-sm"><Flame className="w-4 h-4" />{user.streak || 0} day streak</span> : undefined} />
      {section === 'dashboard' && <Dashboard go={go} hasCollege={hasCollege} userId={String(user.id)} />}
      {section === 'practice' && (isMobile ? (
        <DesktopOnlyGate
          feature="DSA Practice"
          description="DSA Practice includes the multi-language code editor, custom test runner, and problem solver built for desktop and laptop screens."
          onBack={() => setSection('dashboard')}
        />
      ) : <>
        <Tabs active={practiceTab} onChange={(t) => setPracticeTab(t as any)} tabs={[{ id: 'global', label: 'Global bank' }, { id: 'bookmarked', label: 'Bookmarked' }]} />
        {practiceTab === 'global'
          ? <GlobalBank notify={notify} onOpen={setOpenQuestion} initialTopic={topicFilter} />
          : <QuestionList scope="bookmarked" onOpen={setOpenQuestion} />}
      </>)}
      {section === 'college' && (isMobile ? (
        <DesktopOnlyGate
          feature="College Questions"
          description="Solving college coding questions uses the code editor and test runner, which require a desktop or laptop computer."
          onBack={() => setSection('dashboard')}
        />
      ) : hasCollege
        ? <QuestionList scope="college" onOpen={setOpenQuestion} />
        : <Empty>Join a college with an invitation link to see college questions.</Empty>)}
      {section === 'assessments' && (hasCollege ? <Assessments onStart={setGate} notify={notify} isMobile={isMobile} /> : <Empty>Join a college to take assessments.</Empty>)}
      {section === 'materials' && (hasCollege ? <Materials /> : <Empty>Join a college to see learning material.</Empty>)}
      {section === 'progress' && <Progress onOpen={setOpenQuestion} />}
      {section === 'leaderboard' && <LeaderboardPanel user={user} notify={notify} />}
    </div>
  );
};
