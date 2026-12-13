import React, { useRef, useState } from 'react';
import { Plus, Upload, Copy, KeyRound, Ban, CheckCircle2, Link2, Download, Pencil } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import {
  Badge, Btn, Card, CheckList, DesktopOnlyGate, Empty, Field, ListInput, Modal, Notify, PageHeader, Select, Spinner, Stat, Table, Td, Tabs,
  TextArea, TextInput, downloadCsv, fmtDate, useLoad, cx
} from './ui';
import { CredentialsList, LeaderboardPanel } from './shared';
import { QuestionManager } from './QuestionManager';
import { AutoGrid, DashboardGrid, ShowMore, Widget } from './DashboardGrid';
import { useIsMobileDevice } from './proctoring';

export type CollegeAdminSection = 'overview' | 'users' | 'import' | 'invitations' | 'structure' | 'questions' | 'leaderboard';

const copy = (text: string, notify: Notify) => { navigator.clipboard?.writeText(text); notify('Copied to clipboard', 'success'); };

const Overview: React.FC<{ userId: string; go: (s: CollegeAdminSection) => void }> = ({ userId, go }) => {
  const { data, loading, error } = useLoad(() => platformApi.college.analytics(), [], 'college:analytics');
  const recentUsers = useLoad(() => platformApi.college.users({}), [], 'college:users:all');
  if (loading) return <Spinner />;
  if (error || !data) return <Empty>{error}</Empty>;
  const d: any = data;
  const count = (role: string, status = 'active') => d.users.find((u: any) => u._id.role === role && u._id.status === status)?.count || 0;
  const qStatus = (s: string) => d.questions.find((q: any) => q._id === s)?.count || 0;
  const users = ((recentUsers.data as any[]) || []).slice().sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const pct = (used: number, total: number) => (total ? Math.min(100, Math.round((used / total) * 100)) : 0);
  const widgets: Widget[] = [
    {
      id: 'stats', title: 'Overview', span: 3, bare: true,
      render: () => (
        <AutoGrid min={200}>
          <Stat label="Students" value={`${d.capacity.students.used} / ${d.capacity.students.total}`} sub={`${Math.max(0, d.capacity.students.total - d.capacity.students.used)} seats left · ${count('student', 'disabled')} disabled`} tone="emerald" />
          <Stat label="Lecturers" value={`${d.capacity.lecturers.used} / ${d.capacity.lecturers.total}`} sub={`${count('lecturer', 'disabled')} disabled`} tone="sky" />
          <Stat label="Assessments" value={d.assessments} sub={`${d.attempts} attempts · avg ${d.averageScorePercent}%`} tone="violet" />
          <Stat label="AI requests this month" value={d.ai.requestsThisMonth} sub={d.ai.monthlyBudget ? `of ${d.ai.monthlyBudget} budget` : 'no budget limit'} tone="amber" />
        </AutoGrid>
      )
    },
    {
      id: 'capacity', span: 1, title: 'Seat usage',
      render: () => (
        <div className="space-y-3 text-xs">
          {[['Students', d.capacity.students], ['Lecturers', d.capacity.lecturers]].map(([label, c]: any) => (
            <div key={label}>
              <div className="flex justify-between text-zinc-400 mb-1"><span>{label}</span><span>{c.used}/{c.total}</span></div>
              <div className="h-2 bg-zinc-800 rounded"><div className={cx('h-2 rounded', pct(c.used, c.total) > 90 ? 'bg-red-500' : 'bg-emerald-500')} style={{ width: `${pct(c.used, c.total)}%` }} /></div>
            </div>
          ))}
        </div>
      )
    },
    {
      id: 'questions', span: 2, title: 'College question bank',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('questions')}>Open</Btn>,
      render: () => (
        <AutoGrid min={110} className="text-center">
          {['draft', 'approved', 'published', 'archived'].map((s) => <div key={s} className="py-2"><div className="text-xl font-bold text-white">{qStatus(s)}</div><Badge>{s}</Badge></div>)}
        </AutoGrid>
      )
    },
    {
      id: 'departments', span: 2, title: 'Questions solved by department',
      render: () => d.solvedByDepartment.length === 0 ? <Empty>No solved questions yet.</Empty> : (
        <Table head={['Department', 'Active students', 'Questions solved']}>
          {d.solvedByDepartment.map((x: any) => <tr key={x.department}><Td>{x.department}</Td><Td>{x.students}</Td><Td>{x.solved}</Td></tr>)}
        </Table>
      )
    },
    {
      id: 'newusers', span: 1, title: 'Newest accounts',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('users')}>All users</Btn>,
      render: () => (
        <ShowMore items={users} initial={6} empty={<Empty>No users yet.</Empty>} render={(u: any) => (
          <div key={u.id} className="flex items-center gap-2 py-1 text-sm"><span className="flex-1 truncate text-white">{u.name}</span><span className="text-[11px] text-zinc-500">{u.role}</span></div>
        )} />
      )
    }
  ];
  return <DashboardGrid storageKey={`college_admin:${userId}`} widgets={widgets} />;
};

const UserForm: React.FC<{ role: 'lecturer' | 'student'; college: any; notify: Notify; onClose: (created?: any) => void }> = ({ role, college, notify, onClose }) => {
  const [f, setF] = useState({ name: '', email: '', department: '', batch: '', rollNumber: '', assignedDepartments: [] as string[], assignedBatches: [] as string[] });
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      const r = role === 'lecturer' ? await platformApi.college.createLecturer(f) : await platformApi.college.createStudent(f);
      notify(`${role === 'lecturer' ? 'Lecturer' : 'Student'} account created`, 'success');
      onClose({ name: r.user.name, email: r.user.email, tempPassword: r.tempPassword });
    } catch (e: any) { notify(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title={`Add ${role}`} onClose={() => onClose()} footer={<Btn loading={busy} onClick={submit}>Create account</Btn>}>
      <div className="space-y-3">
        <Field label="Full name"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Email (login)"><TextInput type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
        {role === 'student' ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field label="Department"><Select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}><option value="">—</option>{college.departments.map((d: string) => <option key={d}>{d}</option>)}</Select></Field>
            <Field label="Batch"><Select value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })}><option value="">—</option>{college.batches.map((b: string) => <option key={b}>{b}</option>)}</Select></Field>
            <Field label="Roll number"><TextInput value={f.rollNumber} onChange={(e) => setF({ ...f, rollNumber: e.target.value })} /></Field>
          </div>
        ) : (
          <>
            <Field label="Assigned departments" hint="Empty = can publish to the whole college"><CheckList options={college.departments} value={f.assignedDepartments} onChange={(v) => setF({ ...f, assignedDepartments: v })} /></Field>
            <Field label="Assigned batches"><CheckList options={college.batches} value={f.assignedBatches} onChange={(v) => setF({ ...f, assignedBatches: v })} /></Field>
          </>
        )}
        <p className="text-xs text-zinc-500">A temporary password is generated. The user must change it at first login.</p>
      </div>
    </Modal>
  );
};

const EditUser: React.FC<{ u: any; college: any; notify: Notify; onClose: (changed: boolean) => void }> = ({ u, college, notify, onClose }) => {
  const [f, setF] = useState({ department: u.department || '', batch: u.batch || '', rollNumber: u.rollNumber || '', assignedDepartments: u.assignedDepartments || [], assignedBatches: u.assignedBatches || [] });
  const save = async () => {
    try { await platformApi.college.updateUser(u.id, u.role === 'lecturer' ? { assignedDepartments: f.assignedDepartments, assignedBatches: f.assignedBatches } : { department: f.department, batch: f.batch, rollNumber: f.rollNumber }); notify('Saved', 'success'); onClose(true); }
    catch (e: any) { notify(e.message, 'error'); }
  };
  return (
    <Modal title={`Edit ${u.name}`} onClose={() => onClose(false)} footer={<Btn onClick={save}>Save</Btn>}>
      {u.role === 'student' ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <Field label="Department"><Select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}><option value="">—</option>{college.departments.map((d: string) => <option key={d}>{d}</option>)}</Select></Field>
          <Field label="Batch"><Select value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })}><option value="">—</option>{college.batches.map((b: string) => <option key={b}>{b}</option>)}</Select></Field>
          <Field label="Roll number"><TextInput value={f.rollNumber} onChange={(e) => setF({ ...f, rollNumber: e.target.value })} /></Field>
        </div>
      ) : (
        <div className="space-y-3">
          <Field label="Assigned departments" hint="Empty = whole college"><CheckList options={college.departments} value={f.assignedDepartments} onChange={(v) => setF({ ...f, assignedDepartments: v })} /></Field>
          <Field label="Assigned batches"><CheckList options={college.batches} value={f.assignedBatches} onChange={(v) => setF({ ...f, assignedBatches: v })} /></Field>
        </div>
      )}
    </Modal>
  );
};

const Users: React.FC<{ college: any; notify: Notify }> = ({ college, notify }) => {
  const [role, setRole] = useState('student');
  const [search, setSearch] = useState('');
  const [department, setDepartment] = useState('');
  const [batch, setBatch] = useState('');
  const [adding, setAdding] = useState<'lecturer' | 'student' | null>(null);
  const [editing, setEditing] = useState<any>(null);
  const [creds, setCreds] = useState<any[]>([]);
  const { data, loading, reload } = useLoad(() => platformApi.college.users({ role, search, department, batch }), [role, search, department, batch]);
  const list = (data as any[]) || [];
  const toggle = async (u: any) => {
    try { await platformApi.college.updateUser(u.id, { status: u.status === 'active' ? 'disabled' : 'active' }); notify(u.status === 'active' ? 'Account disabled and signed out' : 'Account enabled', 'success'); reload(); }
    catch (e: any) { notify(e.message, 'error'); }
  };
  const reset = async (u: any) => {
    if (!confirm(`Reset password for ${u.name}? They will be signed out.`)) return;
    try { const r = await platformApi.college.resetPassword(u.id); setCreds([{ name: u.name, email: u.email, tempPassword: r.tempPassword }]); }
    catch (e: any) { notify(e.message, 'error'); }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 items-center">
        <Tabs active={role} onChange={setRole} tabs={[{ id: 'student', label: 'Students' }, { id: 'lecturer', label: 'Lecturers' }, { id: 'college_admin', label: 'Admins' }]} />
        <div className="flex-1" />
        <Btn variant="outline" onClick={() => setAdding('lecturer')}><Plus className="w-3.5 h-3.5" />Lecturer</Btn>
        <Btn onClick={() => setAdding('student')}><Plus className="w-3.5 h-3.5" />Student</Btn>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <TextInput placeholder="Search name, email or roll number" value={search} onChange={(e) => setSearch(e.target.value)} />
        {role === 'student' && <>
          <Select value={department} onChange={(e) => setDepartment(e.target.value)} className="sm:!w-40"><option value="">All departments</option>{college.departments.map((d: string) => <option key={d}>{d}</option>)}</Select>
          <Select value={batch} onChange={(e) => setBatch(e.target.value)} className="sm:!w-32"><option value="">All batches</option>{college.batches.map((b: string) => <option key={b}>{b}</option>)}</Select>
        </>}
      </div>
      <CredentialsList rows={creds} />
      {loading ? <Spinner /> : list.length === 0 ? <Empty>No users found.</Empty> : (
        <Table head={['Name', 'Email', role === 'lecturer' ? 'Scope' : 'Dept / Batch / Roll', 'Status', 'Last login', '']}>
          {list.map((u) => (
            <tr key={u.id}>
              <Td className="text-white">{u.name}{u.mustChangePassword && <Badge tone="pending" className="ml-1">temp password</Badge>}</Td>
              <Td>{u.email}</Td>
              <Td className="text-xs">{u.role === 'lecturer' ? ([...u.assignedDepartments, ...u.assignedBatches].join(', ') || 'Whole college') : `${u.department || '—'} / ${u.batch || '—'} / ${u.rollNumber || '—'}`}</Td>
              <Td><Badge>{u.status}</Badge></Td>
              <Td className="text-xs">{fmtDate(u.lastLoginDate)}</Td>
              <Td>
                {u.role !== 'college_admin' && (
                  <div className="flex gap-1 justify-end">
                    <Btn size="sm" variant="ghost" title="Edit" onClick={() => setEditing(u)}><Pencil className="w-3.5 h-3.5" /></Btn>
                    <Btn size="sm" variant="ghost" title="Reset password" onClick={() => reset(u)}><KeyRound className="w-3.5 h-3.5" /></Btn>
                    <Btn size="sm" variant={u.status === 'active' ? 'ghost' : 'success'} title={u.status === 'active' ? 'Disable' : 'Enable'} onClick={() => toggle(u)}>
                      {u.status === 'active' ? <Ban className="w-3.5 h-3.5" /> : <><CheckCircle2 className="w-3.5 h-3.5" />Enable</>}
                    </Btn>
                  </div>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
      {adding && <UserForm role={adding} college={college} notify={notify} onClose={(c) => { setAdding(null); if (c) { setCreds([c]); reload(); } }} />}
      {editing && <EditUser u={editing} college={college} notify={notify} onClose={(c) => { setEditing(null); if (c) reload(); }} />}
    </div>
  );
};

const Import: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [csv, setCsv] = useState('name,email,department,batch,rollNumber\n');
  const [preview, setPreview] = useState<any>(null);
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const run = async (dryRun: boolean) => {
    setBusy(true);
    try {
      const r = await platformApi.college.importStudents(csv, dryRun);
      if (dryRun) { setPreview(r); setResult(null); } else { setResult(r); setPreview(null); notify(`${r.created.length} students created`, 'success'); }
    } catch (e: any) { notify(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card title="Paste or upload CSV" actions={<>
        <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setCsv(await f.text()); e.target.value = ''; }} />
        <Btn size="sm" variant="outline" onClick={() => fileRef.current?.click()}><Upload className="w-3.5 h-3.5" />Upload .csv</Btn>
      </>}>
        <TextArea rows={14} value={csv} onChange={(e) => setCsv(e.target.value)} />
        <p className="text-[11px] text-zinc-500 mt-2">Header row required. Columns: <code>name, email, department, batch, rollNumber</code>. Export Excel sheets as CSV first. Up to 2000 rows per import.</p>
        <div className="flex gap-2 mt-3">
          <Btn variant="outline" loading={busy} onClick={() => run(true)}>Validate (dry run)</Btn>
          <Btn loading={busy} disabled={!preview || preview.valid === 0 || preview.valid > preview.remainingCapacity} onClick={() => run(false)}>Import {preview?.valid || ''} students</Btn>
        </div>
      </Card>
      <div className="space-y-3">
        {preview && (
          <Card title="Validation result">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-3">
              <Stat label="Valid" value={preview.valid} tone="emerald" />
              <Stat label="Errors" value={preview.invalid} tone="amber" />
              <Stat label="Seats left" value={preview.remainingCapacity} tone={preview.valid > preview.remainingCapacity ? 'amber' : 'sky'} />
            </div>
            {preview.valid > preview.remainingCapacity && <p className="text-sm text-amber-300 mb-2">Not enough seats. Ask the platform owner to raise the student capacity.</p>}
            {preview.errors.length > 0 && (
              <Table head={['Row', 'Email', 'Problem']}>{preview.errors.map((e: any) => <tr key={e.row}><Td>{e.row}</Td><Td>{e.email}</Td><Td className="text-amber-300">{e.errors.join('; ')}</Td></tr>)}</Table>
            )}
          </Card>
        )}
        {result && (
          <Card title="Import complete" actions={result.created.length > 0 && <Btn size="sm" variant="outline" onClick={() => downloadCsv('student-credentials.csv', [['name', 'email', 'department', 'batch', 'temporaryPassword'], ...result.created.map((c: any) => [c.name, c.email, c.department, c.batch, c.tempPassword])])}><Download className="w-3.5 h-3.5" />Download credentials</Btn>}>
            <p className="text-sm text-zinc-300 mb-2">{result.created.length} created, {result.failed.length} failed.</p>
            <CredentialsList rows={result.created} />
          </Card>
        )}
      </div>
    </div>
  );
};

const Invitations: React.FC<{ college: any; notify: Notify }> = ({ college, notify }) => {
  const { data, loading, reload } = useLoad(() => platformApi.college.invitations());
  const [f, setF] = useState({ role: 'student', department: '', batch: '', maxUses: 60, expiresInDays: 14, email: '', label: '' });
  const [created, setCreated] = useState<any>(null);
  const create = async () => {
    try { const r = await platformApi.college.createInvitation(f); setCreated(r); reload(); }
    catch (e: any) { notify(e.message, 'error'); }
  };
  const list = (data as any[]) || [];
  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
      <Card title="Create invitation link">
        <div className="space-y-3">
          <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="student">Student</option><option value="lecturer">Lecturer</option></Select></Field>
          {f.role === 'student' && <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Department"><Select value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })}><option value="">—</option>{college.departments.map((d: string) => <option key={d}>{d}</option>)}</Select></Field>
            <Field label="Batch"><Select value={f.batch} onChange={(e) => setF({ ...f, batch: e.target.value })}><option value="">—</option>{college.batches.map((b: string) => <option key={b}>{b}</option>)}</Select></Field>
          </div>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Max uses"><TextInput type="number" min={1} value={f.maxUses} onChange={(e) => setF({ ...f, maxUses: Number(e.target.value) })} /></Field>
            <Field label="Expires in (days)"><TextInput type="number" min={1} max={90} value={f.expiresInDays} onChange={(e) => setF({ ...f, expiresInDays: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Lock to one email (optional)"><TextInput value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Label (optional)"><TextInput value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} placeholder="e.g. CSE 2026 section A" /></Field>
          <Btn onClick={create} className="w-full"><Link2 className="w-3.5 h-3.5" />Create link</Btn>
          {created && (
            <div className="border border-emerald-800/60 bg-emerald-950/20 rounded-lg p-3">
              <div className="text-xs text-emerald-300 mb-1">Share this link (shown once):</div>
              <div className="font-mono text-[11px] text-white break-all">{created.url}</div>
              <Btn size="sm" variant="outline" className="mt-2" onClick={() => copy(created.url, notify)}><Copy className="w-3 h-3" />Copy</Btn>
            </div>
          )}
          <p className="text-[11px] text-zinc-500">Seats are checked when each person registers, so a link can never exceed your capacity.</p>
        </div>
      </Card>
      <Card title="Invitations" className="lg:col-span-2">
        {loading ? <Spinner /> : list.length === 0 ? <Empty>No invitations yet.</Empty> : (
          <Table head={['Label', 'Role', 'Dept / Batch', 'Used', 'Expires', 'Status', '']}>
            {list.map((i) => {
              const status = i.revoked ? 'revoked' : new Date(i.expiresAt) < new Date() ? 'expired' : i.uses >= i.maxUses ? 'used up' : 'active';
              return (
                <tr key={i._id}>
                  <Td>{i.label || i.email || '—'}</Td><Td>{i.role}</Td><Td className="text-xs">{i.department || '—'} / {i.batch || '—'}</Td>
                  <Td>{i.uses}/{i.maxUses}</Td><Td className="text-xs">{fmtDate(i.expiresAt)}</Td><Td><Badge tone={status === 'active' ? 'active' : 'disabled'}>{status}</Badge></Td>
                  <Td>{status === 'active' && <Btn size="sm" variant="ghost" onClick={async () => { await platformApi.college.revokeInvitation(i._id); reload(); }}>Revoke</Btn>}</Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>
    </div>
  );
};

const Structure: React.FC<{ college: any; notify: Notify; onSaved: () => void }> = ({ college, notify, onSaved }) => {
  const [departments, setDepartments] = useState<string[]>(college.departments);
  const [batches, setBatches] = useState<string[]>(college.batches);
  const [contactEmail, setContactEmail] = useState(college.contactEmail || '');
  const save = async () => {
    try { await platformApi.college.updateProfile({ departments, batches, contactEmail }); notify('Saved', 'success'); onSaved(); }
    catch (e: any) { notify(e.message, 'error'); }
  };
  return (
    <Card title="Academic structure">
      <div className="space-y-4 max-w-2xl">
        <Field label="Departments / branches" hint="Comma separated, e.g. CSE, ECE, IT"><ListInput value={departments} onChange={setDepartments} /></Field>
        <Field label="Batches / academic years" hint="Comma separated, e.g. 2026, 2027"><ListInput value={batches} onChange={setBatches} /></Field>
        <Field label="Contact email"><TextInput value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} /></Field>
        <div className="text-xs text-zinc-500">Capacity, validity and feature entitlements are managed by the NextGen Scholars platform owner. Current plan: {college.studentCapacity} students, {college.lecturerCapacity} lecturers{college.validUntil ? `, valid until ${fmtDate(college.validUntil)}` : ''}.</div>
        <Btn onClick={save}>Save</Btn>
      </div>
    </Card>
  );
};

export const CollegeAdminWorkspace: React.FC<{ section: CollegeAdminSection; setSection?: (s: CollegeAdminSection) => void; user: any; notify: Notify }> = ({ section, setSection, user, notify }) => {
  const onNavigate = (s: CollegeAdminSection) => setSection?.(s);
  const isMobile = useIsMobileDevice();
  const { data: college, loading, reload } = useLoad(() => platformApi.college.profile(), [], 'college:profile');
  if (loading || !college) return <Spinner />;
  const c: any = college;
  const titles: Record<CollegeAdminSection, [string, string]> = {
    overview: [c.name, `${c.code} · college administration`],
    users: ['Users', 'Lecturers and students in your college. Disabling an account signs it out immediately and frees a seat.'],
    import: ['Bulk import students', 'Validate a CSV first, then create accounts with temporary passwords.'],
    invitations: ['Invitations', 'Self-registration links that place people directly into your college.'],
    structure: ['Departments & batches', 'Used for student groups, publishing and analytics.'],
    questions: ['College question bank', 'Read-only overview of questions your lecturers created.'],
    leaderboard: ['Leaderboards', 'Rankings for your college.']
  };
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <PageHeader title={titles[section][0]} subtitle={titles[section][1]} />
      {section === 'overview' && <Overview userId={String(user.id)} go={onNavigate} />}
      {section === 'users' && <Users college={c} notify={notify} />}
      {section === 'import' && (isMobile ? (
        <DesktopOnlyGate
          feature="Bulk Student Import"
          description="Uploading, validating, and importing CSV spreadsheets requires a desktop or laptop computer."
          availableHint="On mobile, you can still view analytics, manage users, create invitation links, and check leaderboards."
          onBack={() => onNavigate('overview')}
          backLabel="Back to Overview"
        />
      ) : <Import notify={notify} />)}
      {section === 'invitations' && <Invitations college={c} notify={notify} />}
      {section === 'structure' && <Structure college={c} notify={notify} onSaved={reload} />}
      {section === 'questions' && (isMobile ? (
        <DesktopOnlyGate
          feature="College Question Bank"
          description="Browsing and previewing coding problems with the code editor requires a desktop or laptop computer."
          availableHint="On mobile, you can still view analytics, manage users, create invitation links, and check leaderboards."
          onBack={() => onNavigate('overview')}
          backLabel="Back to Overview"
        />
      ) : <QuestionManager user={user} notify={notify} readOnly />)}
      {section === 'leaderboard' && <LeaderboardPanel user={{ ...user, college: c }} notify={notify} />}
    </div>
  );
};
