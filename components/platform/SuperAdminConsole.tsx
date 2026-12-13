import React, { useState } from 'react';
import { Plus, Pencil, UserPlus, Link2, Copy, Power, PauseCircle, RefreshCw } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { Badge, Btn, Card, DateTimeInput, DesktopOnlyGate, Empty, Field, ListInput, Modal, Notify, PageHeader, Select, Spinner, Stat, Table, Td, TextInput, fmtDate, toLocalInput, useLoad } from './ui';
import { CredentialsList } from './shared';
import { QuestionManager } from './QuestionManager';
import { AutoGrid, DashboardGrid, ShowMore, Widget } from './DashboardGrid';
import { useIsMobileDevice } from './proctoring';

export type SuperAdminSection = 'overview' | 'colleges' | 'questions' | 'usage' | 'users' | 'audit';

const FEATURES: [string, string][] = [
  ['aiTutor', 'AI coding tutor'], ['lecturerGeneration', 'Lecturer AI generation'], ['assessments', 'Assessments'],
  ['analytics', 'Analytics'], ['community', 'Community'], ['voice', 'Voice agent (non-students only)']
];

const CollegeForm: React.FC<{ college?: any; notify: Notify; onClose: (changed: boolean) => void }> = ({ college, notify, onClose }) => {
  const [f, setF] = useState<any>(college ? { ...college, validUntil: toLocalInput(college.validUntil) } : {
    name: '', code: '', contactEmail: '', allowedEmailDomains: [], status: 'active', studentCapacity: 500, lecturerCapacity: 25,
    aiMonthlyRequestBudget: 20000, validUntil: toLocalInput(new Date(Date.now() + 365 * 86400000)), departments: ['CSE', 'ECE', 'IT'], batches: [],
    features: { aiTutor: true, lecturerGeneration: true, assessments: true, analytics: true, community: true, voice: false }
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      const body = {
        name: f.name, code: f.code, contactEmail: f.contactEmail, allowedEmailDomains: f.allowedEmailDomains, status: f.status,
        studentCapacity: Number(f.studentCapacity), lecturerCapacity: Number(f.lecturerCapacity), aiMonthlyRequestBudget: Number(f.aiMonthlyRequestBudget),
        validUntil: f.validUntil ? new Date(f.validUntil).toISOString() : null, features: f.features,
        ...(college ? {} : { departments: f.departments, batches: f.batches })
      };
      if (college) await platformApi.admin.updateCollege(college._id, body); else await platformApi.admin.createCollege(body);
      notify(college ? 'College updated' : 'College created', 'success');
      onClose(true);
    } catch (e: any) { notify(e.message, 'error'); } finally { setBusy(false); }
  };
  return (
    <Modal title={college ? `Edit ${college.name}` : 'Authorize a new college'} wide onClose={() => onClose(false)} footer={<Btn loading={busy} onClick={save}>{college ? 'Save' : 'Create college'}</Btn>}>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field label="College name" className="sm:col-span-2"><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="Code"><TextInput value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="ABC001" /></Field>
          </div>
          <Field label="Verified contact email"><TextInput value={f.contactEmail} onChange={(e) => setF({ ...f, contactEmail: e.target.value })} /></Field>
          <Field label="Allowed email domains (informational)" hint="Not used on its own to grant access."><ListInput value={f.allowedEmailDomains} onChange={(v) => setF({ ...f, allowedEmailDomains: v })} placeholder="abc.edu.in" /></Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="Status"><Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="pending">Pending</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="expired">Expired</option></Select></Field>
            <Field label="Valid until"><DateTimeInput value={f.validUntil} onChange={(validUntil) => setF({ ...f, validUntil })} placeholder="No expiry" /></Field>
          </div>
          {!college && <>
            <Field label="Departments" hint="College admins can change these later"><ListInput value={f.departments} onChange={(v) => setF({ ...f, departments: v })} /></Field>
            <Field label="Batches"><ListInput value={f.batches} onChange={(v) => setF({ ...f, batches: v })} placeholder="2026, 2027" /></Field>
          </>}
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field label="Student capacity"><TextInput type="number" min={0} value={f.studentCapacity} onChange={(e) => setF({ ...f, studentCapacity: e.target.value })} /></Field>
            <Field label="Lecturer capacity"><TextInput type="number" min={0} value={f.lecturerCapacity} onChange={(e) => setF({ ...f, lecturerCapacity: e.target.value })} /></Field>
            <Field label="AI requests / month" hint="0 = unlimited"><TextInput type="number" min={0} value={f.aiMonthlyRequestBudget} onChange={(e) => setF({ ...f, aiMonthlyRequestBudget: e.target.value })} /></Field>
          </div>
          <Card title="Feature entitlements">
            <div className="space-y-2">
              {FEATURES.map(([k, label]) => (
                <label key={k} className="flex items-center gap-2 text-sm text-zinc-300">
                  <input type="checkbox" checked={Boolean(f.features?.[k])} onChange={(e) => setF({ ...f, features: { ...f.features, [k]: e.target.checked } })} />{label}
                </label>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </Modal>
  );
};

const AdminAccess: React.FC<{ college: any; notify: Notify; onClose: () => void }> = ({ college, notify, onClose }) => {
  const { data, reload } = useLoad(() => platformApi.admin.college(college._id), [college._id]);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [creds, setCreds] = useState<any[]>([]);
  const [link, setLink] = useState('');
  const create = async () => {
    try { const r = await platformApi.admin.createCollegeAdmin(college._id, { name, email }); setCreds([{ name: r.user.name, email: r.user.email, tempPassword: r.tempPassword }]); setName(''); setEmail(''); reload(); }
    catch (e: any) { notify(e.message, 'error'); }
  };
  const invite = async () => {
    try { const r = await platformApi.admin.inviteCollegeAdmin(college._id, { email }); setLink(r.url); }
    catch (e: any) { notify(e.message, 'error'); }
  };
  return (
    <Modal title={`College admins — ${college.name}`} onClose={onClose}>
      <div className="space-y-3">
        {(data as any)?.admins?.length ? (
          <Table head={['Name', 'Email', 'Status']}>{(data as any).admins.map((a: any) => <tr key={a._id}><Td>{a.name}</Td><Td>{a.email}</Td><Td><Badge>{a.status || 'active'}</Badge></Td></tr>)}</Table>
        ) : <div className="text-sm text-zinc-500">No college admin yet.</div>}
        <Field label="Name"><TextInput value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Email"><TextInput value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <div className="flex flex-wrap gap-2">
          <Btn onClick={create} disabled={!name || !email}><UserPlus className="w-3.5 h-3.5" />Create with temporary password</Btn>
          <Btn variant="outline" onClick={invite}><Link2 className="w-3.5 h-3.5" />Send invite link instead</Btn>
        </div>
        <CredentialsList rows={creds} />
        {link && <div className="border border-emerald-800/60 bg-emerald-950/20 rounded-lg p-3"><div className="text-xs text-emerald-300 mb-1">Single-use admin invitation (7 days):</div><div className="font-mono text-[11px] break-all text-white">{link}</div><Btn size="sm" variant="outline" className="mt-2" onClick={() => { navigator.clipboard?.writeText(link); notify('Copied', 'success'); }}><Copy className="w-3 h-3" />Copy</Btn></div>}
      </div>
    </Modal>
  );
};

const Colleges: React.FC<{ notify: Notify }> = ({ notify }) => {
  const { data, loading, reload } = useLoad(() => platformApi.admin.colleges(), [], 'admin:colleges');
  const [editing, setEditing] = useState<any>(undefined);
  const [admins, setAdmins] = useState<any>(null);
  const setStatus = async (c: any, status: string) => {
    if (status === 'suspended' && !confirm(`Suspend ${c.name}? All its users lose access immediately. Data is kept.`)) return;
    try { await platformApi.admin.updateCollege(c._id, { status }); notify(`College ${status}`, 'success'); reload(); } catch (e: any) { notify(e.message, 'error'); }
  };
  const renew = async (c: any) => {
    const base = c.validUntil && new Date(c.validUntil) > new Date() ? new Date(c.validUntil) : new Date();
    try { await platformApi.admin.updateCollege(c._id, { validUntil: new Date(base.getTime() + 365 * 86400000).toISOString(), status: 'active' }); notify('Renewed for 1 year', 'success'); reload(); } catch (e: any) { notify(e.message, 'error'); }
  };
  const list = (data as any[]) || [];
  return (
    <div>
      <div className="flex justify-end mb-3"><Btn onClick={() => setEditing(null)}><Plus className="w-3.5 h-3.5" />Authorize college</Btn></div>
      {loading ? <Spinner /> : list.length === 0 ? <Empty>No colleges yet.</Empty> : (
        <Table head={['College', 'Status', 'Students', 'Lecturers', 'AI this month', 'Valid until', '']}>
          {list.map((c) => {
            const expired = c.validUntil && new Date(c.validUntil) < new Date();
            return (
              <tr key={c._id}>
                <Td className="text-white">{c.name}<div className="text-[11px] text-zinc-500">{c.code} · {c.contactEmail || 'no contact'}</div></Td>
                <Td><Badge>{expired && c.status === 'active' ? 'expired' : c.status}</Badge></Td>
                <Td>{c.studentCount}/{c.studentCapacity}<div className="text-[11px] text-zinc-500">{c.studentsRemaining} left</div></Td>
                <Td>{c.lecturerCount}/{c.lecturerCapacity}</Td>
                <Td>{c.aiUsageThisMonth}{c.aiMonthlyRequestBudget ? ` / ${c.aiMonthlyRequestBudget}` : ''}<div className="text-[11px] text-zinc-500">{c.aiTokensThisMonth.toLocaleString()} tokens</div></Td>
                <Td className="text-xs">{fmtDate(c.validUntil)}</Td>
                <Td>
                  <div className="flex gap-1 justify-end">
                    <Btn size="sm" variant="ghost" title="Edit" onClick={() => setEditing(c)}><Pencil className="w-3.5 h-3.5" /></Btn>
                    <Btn size="sm" variant="ghost" title="College admins" onClick={() => setAdmins(c)}><UserPlus className="w-3.5 h-3.5" /></Btn>
                    <Btn size="sm" variant="ghost" title="Renew 1 year" onClick={() => renew(c)}><RefreshCw className="w-3.5 h-3.5" /></Btn>
                    {c.status === 'active'
                      ? <Btn size="sm" variant="ghost" title="Suspend" onClick={() => setStatus(c, 'suspended')}><PauseCircle className="w-3.5 h-3.5 text-red-400" /></Btn>
                      : <Btn size="sm" variant="success" onClick={() => setStatus(c, 'active')}><Power className="w-3.5 h-3.5" />Activate</Btn>}
                  </div>
                </Td>
              </tr>
            );
          })}
        </Table>
      )}
      {editing !== undefined && <CollegeForm college={editing || undefined} notify={notify} onClose={(c) => { setEditing(undefined); if (c) reload(); }} />}
      {admins && <AdminAccess college={admins} notify={notify} onClose={() => { setAdmins(null); reload(); }} />}
    </div>
  );
};

const Overview: React.FC<{ userId: string; go: (s: SuperAdminSection) => void }> = ({ userId, go }) => {
  const { data, loading } = useLoad(() => platformApi.admin.overview(), [], 'admin:overview');
  const colleges = useLoad(() => platformApi.admin.colleges(), [], 'admin:colleges');
  const audit = useLoad(() => platformApi.admin.audit({ limit: 200 }), [], 'admin:audit');
  if (loading || !data) return <Spinner />;
  const d: any = data;
  const list: any[] = (colleges.data as any[]) || [];
  const fullest = list.slice().sort((a, b) => (b.studentCount / (b.studentCapacity || 1)) - (a.studentCount / (a.studentCapacity || 1)));
  const expiring = list.filter((c) => c.validUntil && new Date(c.validUntil).getTime() - Date.now() < 45 * 86400000)
    .sort((a, b) => new Date(a.validUntil).getTime() - new Date(b.validUntil).getTime());
  const widgets: Widget[] = [
    {
      id: 'stats', title: 'Platform', span: 3, bare: true,
      render: () => (
        <AutoGrid min={180}>
          <Stat label="Colleges" value={d.colleges} sub={`${d.activeColleges} active`} tone="violet" />
          <Stat label="Students" value={d.usersByRole.student || 0} tone="emerald" />
          <Stat label="Lecturers" value={d.usersByRole.lecturer || 0} sub={`${d.usersByRole.college_admin || 0} college admins`} tone="sky" />
          <Stat label="Global questions" value={d.globalQuestions} sub="published in the NextGen bank" tone="amber" />
          <Stat label="Assessments" value={d.assessments} tone="zinc" />
          <Stat label="Code submissions" value={d.submissions} tone="zinc" />
          <Stat label="AI requests this month" value={d.aiRequestsThisMonth} tone="zinc" />
        </AutoGrid>
      )
    },
    {
      id: 'capacity', span: 2, title: 'College seat usage',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('colleges')}>Manage</Btn>,
      render: () => (
        <div className="space-y-2.5">
          <ShowMore items={fullest} initial={6} empty={<Empty>No colleges yet.</Empty>} render={(c: any) => {
            const pct = c.studentCapacity ? Math.min(100, Math.round((c.studentCount / c.studentCapacity) * 100)) : 0;
            return (
              <div key={c._id} className="text-xs">
                <div className="flex justify-between text-zinc-300 mb-1"><span className="truncate">{c.name} <span className="text-zinc-600">{c.code}</span></span><span className="text-zinc-500">{c.studentCount}/{c.studentCapacity}</span></div>
                <div className="h-1.5 bg-zinc-800 rounded"><div className={pct > 90 ? 'h-1.5 rounded bg-red-500' : 'h-1.5 rounded bg-emerald-500'} style={{ width: `${pct}%` }} /></div>
              </div>
            );
          }} />
        </div>
      )
    },
    {
      id: 'expiring', span: 1, title: 'Renewals due (45 days)',
      render: () => (
        <ShowMore items={expiring} initial={6} empty={<Empty>Nothing expiring soon.</Empty>} render={(c: any) => (
          <div key={c._id} className="flex items-center gap-2 py-1 text-sm"><span className="flex-1 truncate text-white">{c.name}</span><span className="text-xs text-amber-400 whitespace-nowrap">{fmtDate(c.validUntil)}</span></div>
        )} />
      )
    },
    {
      id: 'audit', span: 3, title: 'Recent administrative activity',
      actions: <Btn size="sm" variant="ghost" onClick={() => go('audit')}>Full log</Btn>,
      render: () => (
        <ShowMore items={(audit.data as any[]) || []} initial={8} empty={<Empty>No activity yet.</Empty>} render={(l: any) => (
          <div key={l._id} className="flex flex-wrap items-center gap-2 py-1 text-xs">
            <span className="text-zinc-600 w-36">{fmtDate(l.createdAt)}</span>
            <code className="text-violet-300">{l.action}</code>
            <span className="text-zinc-400">{l.actorId?.name || '—'}</span>
          </div>
        )} />
      )
    }
  ];
  return <DashboardGrid storageKey={`super_admin:${userId}`} widgets={widgets} />;
};

const Usage: React.FC = () => {
  const { data, loading } = useLoad(() => platformApi.admin.usage());
  if (loading || !data) return <Spinner />;
  const d: any = data;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card title={`AI usage by college since ${fmtDate(d.since)}`}>
        {d.byCollege.length === 0 ? <Empty>No AI usage yet.</Empty> : (
          <Table head={['College', 'Requests', 'Input tokens', 'Output tokens']}>
            {d.byCollege.map((r: any) => <tr key={String(r._id)}><Td>{r.college || (r._id ? 'Unknown' : 'Independent / guests')}</Td><Td>{r.requests}</Td><Td>{r.inputTokens.toLocaleString()}</Td><Td>{r.outputTokens.toLocaleString()}</Td></tr>)}
          </Table>
        )}
      </Card>
      <div className="space-y-4">
        <Card title="By feature">
          {d.byFeature.length === 0 ? <Empty>No data.</Empty> : (
            <Table head={['Feature', 'Requests', 'Avg latency']}>
              {d.byFeature.map((r: any) => <tr key={r._id}><Td>{r._id}</Td><Td>{r.requests}</Td><Td>{Math.round(r.avgLatencyMs)} ms</Td></tr>)}
            </Table>
          )}
        </Card>
        <Card title="Provider errors">
          {d.errors.length === 0 ? <Empty>No errors this month.</Empty> : d.errors.map((e: any) => <div key={e._id} className="text-sm"><Badge tone="disabled">{e._id}</Badge> {e.count}</div>)}
        </Card>
      </div>
    </div>
  );
};

const Users: React.FC = () => {
  const [search, setSearch] = useState('');
  const [role, setRole] = useState('');
  const { data, loading } = useLoad(() => platformApi.admin.users({ search, role }), [search, role]);
  return (
    <div>
      <div className="flex flex-col sm:flex-row gap-2 mb-3">
        <TextInput placeholder="Search name or email" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select value={role} onChange={(e) => setRole(e.target.value)} className="sm:!w-44"><option value="">All roles</option><option value="super_admin">Super admin</option><option value="college_admin">College admin</option><option value="lecturer">Lecturer</option><option value="student">Student</option></Select>
      </div>
      {loading ? <Spinner /> : (
        <Table head={['Name', 'Email', 'Role', 'College', 'Status', 'Joined']}>
          {((data as any[]) || []).map((u) => <tr key={u._id}><Td className="text-white">{u.name}</Td><Td>{u.email}</Td><Td>{(u.role || 'student').replace('_', ' ')}</Td><Td>{u.collegeId?.code || '—'}</Td><Td><Badge>{u.status || 'active'}</Badge></Td><Td className="text-xs">{fmtDate(u.createdAt)}</Td></tr>)}
        </Table>
      )}
    </div>
  );
};

const Audit: React.FC = () => {
  const { data, loading } = useLoad(() => platformApi.admin.audit({ limit: 200 }), [], 'admin:audit');
  if (loading) return <Spinner />;
  const list = (data as any[]) || [];
  return list.length === 0 ? <Empty>No audit entries yet.</Empty> : (
    <Table head={['When', 'Actor', 'Action', 'Target', 'Details']}>
      {list.map((l) => <tr key={l._id}><Td className="text-xs whitespace-nowrap">{fmtDate(l.createdAt)}</Td><Td className="text-xs">{l.actorId?.name || '—'}<div className="text-zinc-600">{l.actorRole}</div></Td><Td><code className="text-xs text-violet-300">{l.action}</code></Td><Td className="text-xs">{l.targetType} {l.targetId?.slice(-6)}</Td><Td className="text-[11px] text-zinc-500 max-w-xs truncate">{JSON.stringify(l.meta)}</Td></tr>)}
    </Table>
  );
};

export const SuperAdminConsole: React.FC<{ section: SuperAdminSection; setSection?: (s: SuperAdminSection) => void; user: any; notify: Notify }> = ({ section, setSection, user, notify }) => {
  const isMobile = useIsMobileDevice();
  const titles: Record<SuperAdminSection, [string, string]> = {
    overview: ['Platform overview', 'NextGen Scholars platform owner console'],
    colleges: ['Colleges', 'Authorize colleges, set capacity and entitlements, suspend or renew access.'],
    questions: ['Global question bank', 'Shared DSA practice questions available to every authorized student.'],
    usage: ['AI usage', 'Requests and tokens per college and feature for the current month.'],
    users: ['All users', 'Search accounts across colleges.'],
    audit: ['Audit log', 'Sensitive administrative and publishing actions.']
  };
  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <PageHeader title={titles[section][0]} subtitle={titles[section][1]} />
      {section === 'overview' && <Overview userId={String(user.id)} go={(s) => setSection?.(s)} />}
      {section === 'colleges' && <Colleges notify={notify} />}
      {section === 'questions' && (isMobile ? (
        <DesktopOnlyGate
          feature="Global Question Bank"
          description="Authoring, editing, and bulk-importing coding problems in the global question bank requires a desktop or laptop computer."
          availableHint="On mobile, you can still view the platform overview, colleges, AI usage, users, and audit logs."
          onBack={() => setSection?.('overview')}
          backLabel="Back to Overview"
        />
      ) : <QuestionManager user={user} notify={notify} />)}
      {section === 'usage' && <Usage />}
      {section === 'users' && <Users />}
      {section === 'audit' && <Audit />}
    </div>
  );
};
