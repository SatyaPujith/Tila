// Pieces used by more than one role workspace.
import React, { useState } from 'react';
import { KeyRound, FileSpreadsheet } from 'lucide-react';
import { platformApi } from '../../services/platformApi';
import { Btn, CheckList, Empty, Field, Notify, Select, Spinner, Table, Td, Tabs, TextInput, cx, useLoad } from './ui';

export const AudiencePicker: React.FC<{
  value: { departments: string[]; batches: string[] };
  onChange: (v: { departments: string[]; batches: string[] }) => void;
  college: any;
  user: any;
}> = ({ value, onChange, college, user }) => {
  const depts = user.assignedDepartments?.length ? user.assignedDepartments : college?.departments || [];
  const batches = user.assignedBatches?.length ? user.assignedBatches : college?.batches || [];
  return (
    <div className="space-y-3">
      <Field label="Departments" hint={user.assignedDepartments?.length ? 'Limited to your assigned departments.' : 'Leave empty for all departments.'}>
        <CheckList options={depts} value={value.departments} onChange={(departments) => onChange({ ...value, departments })} emptyText="Your college has not defined departments." />
      </Field>
      <Field label="Batches" hint={user.assignedBatches?.length ? 'Limited to your assigned batches.' : 'Leave empty for all batches.'}>
        <CheckList options={batches} value={value.batches} onChange={(b) => onChange({ ...value, batches: b })} emptyText="Your college has not defined batches." />
      </Field>
    </div>
  );
};

export const LeaderboardPanel: React.FC<{ user: any; notify: Notify }> = ({ user, notify }) => {
  const hasCollege = Boolean(user.college);
  const isStaff = user.role === 'lecturer' || user.role === 'college_admin';
  const [tab, setTab] = useState(hasCollege ? 'college' : 'global');
  const [department, setDepartment] = useState('');
  const [batch, setBatch] = useState('');
  const [exporting, setExporting] = useState(false);
  const { data, loading, error } = useLoad(
    () => (tab === 'global' ? platformApi.leaderboard.global() : platformApi.leaderboard.college({ department, batch })),
    [tab, department, batch]
  );

  // Full college ranking (every active student, with roll numbers) as an Excel file.
  const exportExcel = async () => {
    setExporting(true);
    try {
      const r = await platformApi.leaderboard.collegeExport({ department, batch });
      const { downloadXlsx } = await import('../../utils/xlsx');
      const head = ['Rank', 'Name', 'Email', 'Roll number', 'Department', 'Batch', 'Total points', 'Practice points', 'Assessment points',
        'Easy solved', 'Medium solved', 'Hard solved', 'Total solved', 'Assessments taken', 'Avg assessment %'];
      const rows = r.rows.map((x: any) => [x.rank, x.name, x.email, x.rollNumber, x.department, x.batch, x.points, x.practicePoints, x.assessmentPoints,
        x.solvedEasy, x.solvedMedium, x.solvedHard, x.solvedTotal, x.assessmentsTaken, x.averageAssessmentPercent ?? '']);
      const filter = [department, batch].filter(Boolean).join('-').replace(/[^A-Za-z0-9-]+/g, '_');
      const date = new Date(r.generatedAt || Date.now()).toISOString().slice(0, 10);
      downloadXlsx(`${r.college?.code || 'college'}-leaderboard${filter ? `-${filter}` : ''}-${date}.xlsx`, [head, ...rows], { sheetName: 'Leaderboard' });
      notify(`Downloaded ${rows.length} student(s)`, 'success');
    } catch (e: any) {
      notify(e?.message || 'Export failed', 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div>
      <Tabs active={tab} onChange={setTab} tabs={[...(hasCollege ? [{ id: 'college', label: `${user.college.name}` }] : []), { id: 'global', label: 'Global (all colleges)' }]} />
      {tab === 'college' && (
        <div className="flex flex-col sm:flex-row flex-wrap gap-2 mb-3">
          <Select value={department} onChange={(e) => setDepartment(e.target.value)} className="sm:!w-48">
            <option value="">All departments</option>
            {(user.college?.departments || []).map((d: string) => <option key={d}>{d}</option>)}
          </Select>
          <Select value={batch} onChange={(e) => setBatch(e.target.value)} className="sm:!w-40">
            <option value="">All batches</option>
            {(user.college?.batches || []).map((b: string) => <option key={b}>{b}</option>)}
          </Select>
          {isStaff && <>
            <div className="hidden sm:block sm:flex-1" />
            <Btn variant="outline" loading={exporting} onClick={exportExcel} title="All students of the college with the filters above">
              <FileSpreadsheet className="w-3.5 h-3.5" />Download Excel
            </Btn>
          </>}
        </div>
      )}
      {tab === 'global' && <p className="text-xs text-zinc-500 mb-3">Only shared NextGen bank questions count here. Private college questions and test results are never shown globally. You can opt out in your profile settings.</p>}
      {loading ? <Spinner /> : error ? <Empty>{error}</Empty> : !(data as any[])?.length ? <Empty>No rankings yet. Solve a question to get on the board.</Empty> : (
        <Table head={['Rank', 'Student', ...(tab === 'global' ? ['College'] : ['Dept', 'Batch']), 'Solved', 'Points']}>
          {(data as any[]).map((r) => (
            <tr key={r.studentId} className={cx(r.isMe && 'bg-violet-950/40')}>
              <Td className="font-bold">{r.rank <= 3 ? ['🥇', '🥈', '🥉'][r.rank - 1] : r.rank}</Td>
              <Td className="text-white">{r.name}{r.isMe && <span className="text-violet-400 text-xs ml-1">(you)</span>}</Td>
              {tab === 'global' ? <Td>{r.college || 'Independent'}</Td> : <><Td>{r.department || '—'}</Td><Td>{r.batch || '—'}</Td></>}
              <Td>{r.solved}</Td>
              <Td className="text-violet-300 font-semibold">{r.points}</Td>
            </tr>
          ))}
        </Table>
      )}
    </div>
  );
};

export const ChangePasswordForm: React.FC<{ notify: Notify; onDone?: () => void; forced?: boolean }> = ({ notify, onDone, forced }) => {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (next.length < 8) return notify('New password must be at least 8 characters', 'error');
    if (next !== confirm) return notify('Passwords do not match', 'error');
    setBusy(true);
    try {
      await platformApi.changePassword(current, next);
      notify('Password changed', 'success');
      setCurrent(''); setNext(''); setConfirm('');
      onDone?.();
    } catch (e: any) {
      notify(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {forced && <div className="flex items-start gap-2 text-sm text-amber-200 bg-amber-950/40 border border-amber-800/60 rounded-lg p-3"><KeyRound className="w-4 h-4 mt-0.5" />Your account was created with a temporary password. Choose a new password to continue.</div>}
      <Field label={forced ? 'Temporary password' : 'Current password'}><TextInput type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" /></Field>
      <Field label="New password" hint="At least 8 characters."><TextInput type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></Field>
      <Field label="Confirm new password"><TextInput type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" /></Field>
      <Btn loading={busy} onClick={submit} className="w-full">Change password</Btn>
    </div>
  );
};

// Shows a one-time list of generated credentials with a CSV download.
export const CredentialsList: React.FC<{ rows: { name: string; email: string; tempPassword: string; [k: string]: any }[] }> = ({ rows }) => (
  rows.length === 0 ? null : (
    <div className="border border-emerald-800/60 bg-emerald-950/20 rounded-xl p-3">
      <div className="text-sm font-semibold text-emerald-300 mb-2">Temporary passwords (shown once — share them securely)</div>
      <Table head={['Name', 'Email', 'Temporary password']}>
        {rows.map((r) => <tr key={r.email}><Td>{r.name}</Td><Td>{r.email}</Td><Td className="font-mono text-emerald-300">{r.tempPassword}</Td></tr>)}
      </Table>
    </div>
  )
);
