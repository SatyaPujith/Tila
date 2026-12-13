// Role-based home. Picks the workspace for the signed-in user's role.
// Navigation here is convenience only; every permission is enforced by the API.
import React, { Suspense, lazy, useEffect, useState } from 'react';
import {
  Terminal, LayoutDashboard, Code2, School, ClipboardList, BookOpen, LineChart, Trophy, Users, Upload, Link2, Building2,
  Database, Activity, ScrollText, LogOut, FlaskConical, Settings, Layers, PanelLeftClose, PanelLeft, User, Menu, X, Monitor
} from 'lucide-react';
import { loader } from '@monaco-editor/react';
import { platformApi } from '../../services/platformApi';
import { prefetch } from '../../services/dataCache';
import { Btn, DesktopOnlyGate, Modal, Notify, Spinner, cx } from './ui';
import { ChangePasswordForm } from './shared';
import { useIsMobileDevice } from './proctoring';
import { ThemeToggle } from '../ThemeToggle';
import { Logo } from '../Logo';
import { ProfilePage } from '../ProfilePage';

// Each role's workspace is a separate chunk, so the first screen loads less code.
const StudentWorkspace = lazy(() => import('./StudentWorkspace').then((m) => ({ default: m.StudentWorkspace })));
const LecturerWorkspace = lazy(() => import('./LecturerWorkspace').then((m) => ({ default: m.LecturerWorkspace })));
const CollegeAdminWorkspace = lazy(() => import('./CollegeAdminWorkspace').then((m) => ({ default: m.CollegeAdminWorkspace })));
const SuperAdminConsole = lazy(() => import('./SuperAdminConsole').then((m) => ({ default: m.SuperAdminConsole })));

type NavItem = { id: string; label: string; icon: React.ReactNode };

const NAV: Record<string, NavItem[]> = {
  student: [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'practice', label: 'DSA Practice', icon: <Code2 className="w-4 h-4" /> },
    { id: 'college', label: 'College Questions', icon: <School className="w-4 h-4" /> },
    { id: 'assessments', label: 'Assessments', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'materials', label: 'Learning Material', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'progress', label: 'My Progress', icon: <LineChart className="w-4 h-4" /> },
    { id: 'leaderboard', label: 'Leaderboards', icon: <Trophy className="w-4 h-4" /> }
  ],
  lecturer: [
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'questions', label: 'Question Bank', icon: <Database className="w-4 h-4" /> },
    { id: 'assessments', label: 'Assessments', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'materials', label: 'Learning Material', icon: <BookOpen className="w-4 h-4" /> },
    { id: 'leaderboard', label: 'Leaderboards', icon: <Trophy className="w-4 h-4" /> }
  ],
  college_admin: [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'users', label: 'Users', icon: <Users className="w-4 h-4" /> },
    { id: 'import', label: 'Bulk Import', icon: <Upload className="w-4 h-4" /> },
    { id: 'invitations', label: 'Invitations', icon: <Link2 className="w-4 h-4" /> },
    { id: 'structure', label: 'Departments & Batches', icon: <Layers className="w-4 h-4" /> },
    { id: 'questions', label: 'Question Bank', icon: <Database className="w-4 h-4" /> },
    { id: 'leaderboard', label: 'Leaderboards', icon: <Trophy className="w-4 h-4" /> }
  ],
  super_admin: [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'colleges', label: 'Colleges', icon: <Building2 className="w-4 h-4" /> },
    { id: 'questions', label: 'Global Question Bank', icon: <Database className="w-4 h-4" /> },
    { id: 'usage', label: 'AI Usage', icon: <Activity className="w-4 h-4" /> },
    { id: 'users', label: 'All Users', icon: <Users className="w-4 h-4" /> },
    { id: 'audit', label: 'Audit Log', icon: <ScrollText className="w-4 h-4" /> }
  ]
};

const ROLE_LABEL: Record<string, string> = { super_admin: 'Platform Owner', college_admin: 'College Admin', lecturer: 'Lecturer', student: 'Student' };

// Keys must match the explicit keys used by useLoad in each workspace ("<key>|[]").
const PREFETCH: Record<string, [string, () => Promise<any>][]> = {
  student: [
    ['student:dashboard|[]', () => platformApi.student.dashboard()],
    ['student:assessments|[]', () => platformApi.assessments.available()],
    ['student:materials|[]', () => platformApi.materials.list()],
    ['student:progress|[]', () => platformApi.student.progress()],
    ['questions:topics|[]', () => platformApi.questions.topics()],
    ['questions:practice|["global","","",""]', () => platformApi.questions.practice({ scope: 'global', topic: '', difficulty: '', search: '', limit: 100 })]
  ],
  lecturer: [
    ['lecturer:questions:mine|[]', () => platformApi.questions.manage({ scope: 'mine' })],
    ['lecturer:assessments|[]', () => platformApi.assessments.manage()],
    ['lecturer:materials|[]', () => platformApi.materials.list(true)],
    ['questions:topics|[]', () => platformApi.questions.topics()]
  ],
  college_admin: [
    ['college:profile|[]', () => platformApi.college.profile()],
    ['college:analytics|[]', () => platformApi.college.analytics()],
    ['college:users:all|[]', () => platformApi.college.users({})]
  ],
  super_admin: [
    ['admin:overview|[]', () => platformApi.admin.overview()],
    ['admin:colleges|[]', () => platformApi.admin.colleges()],
    ['admin:audit|[]', () => platformApi.admin.audit({ limit: 200 })]
  ]
};

const DESKTOP_ONLY_SECTIONS: Record<string, string[]> = {
  student: ['practice', 'college'],
  lecturer: ['questions'],
  college_admin: ['import', 'questions'],
  super_admin: ['questions']
};

const idle = (fn: () => void) => ((window as any).requestIdleCallback ? (window as any).requestIdleCallback(fn, { timeout: 1500 }) : setTimeout(fn, 300));

export const PlatformHome: React.FC<{
  user: any;
  notify: Notify;
  onLogout: () => void;
  onOpenLab: () => void;
  onUserChange: (patch: any) => void;
}> = ({ user, notify, onLogout, onOpenLab, onUserChange }) => {
  const role = user.role || 'student';
  const items = NAV[role] || NAV.student;
  const isMobile = useIsMobileDevice();
  const desktopOnlyIds = DESKTOP_ONLY_SECTIONS[role] || [];
  const sectionKey = `tila:section:${role}`;
  const [section, setSectionState] = useState<string>(() => {
    const saved = sessionStorage.getItem(sectionKey);
    return saved && items.some((i) => i.id === saved) ? saved : items[0].id;
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const setSection = (s: string) => {
    setSectionState(s);
    if (s !== 'lab') sessionStorage.setItem(sectionKey, s);
    setMobileNavOpen(false);
  };
  useEffect(() => {
    if (!isMobile && section === 'lab') setSectionState(items[0].id);
  }, [isMobile, section, items]);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    const saved = localStorage.getItem('tila:sidebarCollapsed');
    return saved ? saved === '1' : window.innerWidth < 1024;
  });
  useEffect(() => { localStorage.setItem('tila:sidebarCollapsed', collapsed ? '1' : '0'); }, [collapsed]);
  const [settings, setSettings] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  // Students and lecturers keep the original AI Lab (tutor + editor notebooks).
  const labAllowed = (role === 'student' || role === 'lecturer') && user.college?.features?.aiTutor !== false;

  // Warm the cache for this role's tabs and preload the code editor while the user looks at the first screen.
  useEffect(() => {
    if (user.mustChangePassword) return;
    idle(() => {
      (PREFETCH[role] || []).forEach(([key, fn]) => prefetch(key, fn));
      if (!isMobile && (role === 'student' || role === 'lecturer' || role === 'super_admin')) loader.init().catch(() => {});
      // Fetch the other workspaces' code in the background too.
      if (role === 'student') import('./StudentWorkspace');
      if (role === 'lecturer') import('./LecturerWorkspace');
    });
  }, [role, user.mustChangePassword, isMobile]);

  if (user.mustChangePassword) {
    return (
      <div className="min-h-screen bg-black flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-zinc-950 border border-zinc-800 rounded-2xl p-6 sm:p-8">
          <h2 className="text-xl font-bold text-white mb-1">Set your password</h2>
          <p className="text-sm text-zinc-500 mb-5">{user.email}</p>
          <ChangePasswordForm forced notify={notify} onDone={() => onUserChange({ mustChangePassword: false })} />
          <button onClick={onLogout} className="text-xs text-zinc-500 hover:text-white mt-4">Sign out</button>
        </div>
      </div>
    );
  }

  const navBtn = (active: boolean, forceExpanded = false) => cx(
    'flex items-center rounded-lg text-xs font-medium border transition-colors',
    collapsed && !forceExpanded ? 'w-9 h-9 justify-center' : 'w-full gap-2.5 px-3 py-2',
    active ? 'bg-violet-600/20 text-violet-300 border-violet-500/30' : 'text-zinc-400 border-transparent hover:text-white hover:bg-zinc-900'
  );

  const openLabOrGate = () => {
    if (isMobile) {
      setSection('lab');
      return;
    }
    setMobileNavOpen(false);
    onOpenLab();
  };

  const renderNavItems = (forceExpanded = false) => (
    <>
      {items.map((it) => {
        const desktopOnly = isMobile && desktopOnlyIds.includes(it.id);
        const isCollapsed = collapsed && !forceExpanded;
        return (
          <button key={it.id} onClick={() => setSection(it.id)} title={isCollapsed ? it.label : undefined} className={navBtn(section === it.id, forceExpanded)}>
            {it.icon}
            {!isCollapsed && <span className="flex-1 text-left truncate">{it.label}</span>}
            {!isCollapsed && desktopOnly && (
              <span title="Desktop / laptop required" className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[9px] font-semibold text-zinc-500">
                <Monitor className="w-2.5 h-2.5" />PC
              </span>
            )}
          </button>
        );
      })}
      {labAllowed && (
        <>
          {collapsed && !forceExpanded ? <div className="h-px w-6 bg-zinc-800 my-2" /> : <div className="pt-3 pb-1 px-3 text-[9px] font-bold uppercase tracking-wider text-zinc-600">Tools</div>}
          <button onClick={openLabOrGate} title={collapsed && !forceExpanded ? 'AI Tutor Lab' : undefined} className={navBtn(section === 'lab', forceExpanded)}>
            <FlaskConical className="w-4 h-4" />
            {!(collapsed && !forceExpanded) && <span className="flex-1 text-left truncate">AI Tutor Lab</span>}
            {!(collapsed && !forceExpanded) && isMobile && (
              <span title="Desktop / laptop required" className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-900 border border-zinc-800 text-[9px] font-semibold text-zinc-500">
                <Monitor className="w-2.5 h-2.5" />PC
              </span>
            )}
          </button>
        </>
      )}
    </>
  );

  const renderFooterExpanded = () => (
    <>
      <button
        onClick={() => { setShowProfile(true); setMobileNavOpen(false); }}
        className="flex items-center gap-2 w-full p-2 rounded-lg hover:bg-zinc-900/50 transition-colors group cursor-pointer"
      >
        <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-600 to-violet-900 flex items-center justify-center text-xs font-bold group-hover:scale-105 transition-transform">
          {user.name?.[0]?.toUpperCase() || '?'}
        </div>
        <div className="flex-1 min-w-0 text-left">
          <div className="text-xs font-semibold text-white truncate">{user.name}</div>
          <div className="text-[10px] text-zinc-500 truncate">View Profile</div>
        </div>
        <User className="w-3.5 h-3.5 text-zinc-600 group-hover:text-zinc-400" />
      </button>
      <div className="text-[10px] text-zinc-500 truncate mt-1 px-2">{user.college ? `${user.college.name} (${user.college.code})` : role === 'super_admin' ? 'All colleges' : 'Independent learner'}</div>
      <div className="flex items-center gap-1 mt-2">
        <ThemeToggle className="w-8 h-8" />
        <Btn size="sm" variant="ghost" onClick={() => { setSettings(true); setMobileNavOpen(false); }}><Settings className="w-3.5 h-3.5" />Settings</Btn>
        <Btn size="sm" variant="ghost" onClick={onLogout}><LogOut className="w-3.5 h-3.5" />Sign out</Btn>
      </div>
    </>
  );

  const activeLabel = section === 'lab' ? 'AI Tutor Lab' : items.find((i) => i.id === section)?.label || 'Workspace';

  return (
    <div className="flex flex-col md:flex-row h-screen supports-[height:100dvh]:h-[100dvh] bg-black text-white overflow-hidden">
      {/* Mobile top bar */}
      <header className="md:hidden h-14 flex-shrink-0 border-b border-zinc-800/70 bg-black px-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            onClick={() => setMobileNavOpen(true)}
            aria-label="Open navigation menu"
            className="w-9 h-9 rounded-lg flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-900 border border-zinc-800/80 flex-shrink-0"
          >
            <Menu className="w-4 h-4" />
          </button>
          <Logo className="w-7 h-7 flex-shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold leading-tight truncate">{activeLabel}</div>
            <div className="text-[10px] text-zinc-500 leading-tight truncate">NextGen Scholars · {ROLE_LABEL[role]}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5 flex-shrink-0">
          <ThemeToggle className="w-8 h-8" />
          <button
            onClick={() => setShowProfile(true)}
            className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-600 to-violet-900 flex items-center justify-center text-xs font-bold"
            title={`${user.name} - View Profile`}
          >
            {user.name?.[0]?.toUpperCase() || '?'}
          </button>
        </div>
      </header>

      {/* Mobile slide-over navigation drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-[120] md:hidden flex">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setMobileNavOpen(false)} />
          <aside className="relative z-10 w-72 max-w-[85vw] h-full bg-zinc-950 border-r border-zinc-800 flex flex-col animate-slideIn">
            <div className="h-14 flex items-center justify-between px-3 border-b border-zinc-800/70">
              <div className="flex items-center gap-2 min-w-0">
                <Logo className="w-7 h-7" />
                <div className="min-w-0">
                  <div className="text-sm font-bold leading-tight truncate">NextGen Scholars</div>
                  <div className="text-[10px] text-zinc-500 leading-tight truncate">Coding Platform · {ROLE_LABEL[role]}</div>
                </div>
              </div>
              <button onClick={() => setMobileNavOpen(false)} aria-label="Close navigation menu"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-900">
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto py-2 px-2 space-y-0.5">
              {renderNavItems(true)}
            </nav>
            <div className="border-t border-zinc-800/70 p-3">
              {renderFooterExpanded()}
            </div>
          </aside>
        </div>
      )}

      {/* Desktop sidebar */}
      <aside className={cx('hidden md:flex flex-shrink-0 border-r border-zinc-800/70 flex-col transition-all duration-200', collapsed ? 'w-14' : 'w-56')}>
        <div className={cx('h-14 flex items-center border-b border-zinc-800/70', collapsed ? 'justify-center px-1' : 'justify-between px-3')}>
          {!collapsed && (
            <div className="flex items-center gap-2 min-w-0">
              <Logo className="w-7 h-7" />
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight">NextGen Scholars</div>
                <div className="text-[10px] text-zinc-500 leading-tight truncate">Coding Platform · {ROLE_LABEL[role]}</div>
              </div>
            </div>
          )}
          <button onClick={() => setCollapsed(!collapsed)} title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-white hover:bg-zinc-900">
            {collapsed ? <PanelLeft className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
          </button>
        </div>
        <nav className={cx('flex-1 overflow-y-auto py-2 space-y-0.5', collapsed ? 'px-2.5 flex flex-col items-center' : 'px-2')}>
          {renderNavItems(false)}
        </nav>
        <div className={cx('border-t border-zinc-800/70', collapsed ? 'p-2 flex flex-col items-center gap-1' : 'p-3')}>
          {collapsed ? (
            <>
              <button
                onClick={() => setShowProfile(true)}
                className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-600 to-violet-900 flex items-center justify-center text-xs font-bold hover:scale-105 transition-transform cursor-pointer"
                title={`${user.name} - View Profile`}
              >
                {user.name?.[0]?.toUpperCase() || '?'}
              </button>
              <ThemeToggle className="w-8 h-8" />
              <button onClick={() => setSettings(true)} title="Settings" className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-white hover:bg-zinc-900"><Settings className="w-4 h-4" /></button>
              <button onClick={onLogout} title="Sign out" className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-white hover:bg-zinc-900"><LogOut className="w-4 h-4" /></button>
            </>
          ) : (
            renderFooterExpanded()
          )}
        </div>
      </aside>
      <main className="flex-1 min-w-0 overflow-y-auto">
        {isMobile && section === 'lab' ? (
          <div className="p-4 sm:p-6 max-w-7xl mx-auto">
            <DesktopOnlyGate
              feature="AI Tutor Lab"
              description="The AI Tutor Lab includes a multi-file code editor and interactive debugging notebooks designed for desktop and laptop computers."
              onBack={() => setSection(items[0].id)}
            />
          </div>
        ) : (
          <Suspense fallback={<Spinner />}>
            {role === 'student' && <StudentWorkspace section={section as any} setSection={(s) => setSection(s)} user={user} notify={notify} />}
            {role === 'lecturer' && <LecturerWorkspace section={section as any} setSection={(s) => setSection(s)} user={user} notify={notify} />}
            {role === 'college_admin' && <CollegeAdminWorkspace section={section as any} setSection={(s) => setSection(s)} user={user} notify={notify} />}
            {role === 'super_admin' && <SuperAdminConsole section={section as any} setSection={(s) => setSection(s)} user={user} notify={notify} />}
          </Suspense>
        )}
      </main>
      {settings && (
        <Modal title="Account settings" onClose={() => setSettings(false)}>
          <div className="space-y-5">
            <div className="text-sm text-zinc-400">
              <div><span className="text-zinc-500">Email:</span> {user.email}</div>
              {user.department && <div><span className="text-zinc-500">Department / batch:</span> {user.department} / {user.batch || '—'}</div>}
              <div className="text-[11px] text-zinc-600 mt-1">College, role, department and batch are managed by your college administrator.</div>
            </div>
            {role === 'student' && (
              <div className="bg-zinc-900/40 border border-zinc-800 rounded-lg p-3">
                <label className="flex items-start gap-3 text-sm cursor-pointer group">
                  <div className="relative flex-shrink-0 mt-0.5">
                    
<input
  type="checkbox"
  checked={user.leaderboardOptIn !== false}
  onChange={async (e) => {
    const checked = e.target.checked;
    try {
      await platformApi.setLeaderboardOptIn(checked);
      onUserChange({ leaderboardOptIn: checked });
      notify(
        checked
          ? 'You will appear on the global leaderboard'
          : 'You are hidden from the global leaderboard',
        'success'
      );
    } catch (err: any) {
      notify(err.message, 'error');
    }
  }}
  className="appearance-none w-5 h-5 rounded border-2
    border-zinc-700 bg-zinc-900 cursor-pointer
    checked:bg-violet-600 checked:border-violet-600
    [background-image:none]
    checked:[background-image:url('data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 16 16%22 fill=%22white%22%3E%3Cpath d=%22M12.207 4.793a1 1 0 010 1.414l-5 5a1 1 0 01-1.414 0l-2-2a1 1 0 011.414-1.414L6.5 9.086l4.293-4.293a1 1 0 011.414 0z%22/%3E%3C/svg%3E')]
    focus:ring-2 focus:ring-violet-500
    focus:ring-offset-2 focus:ring-offset-black
    transition-all"
/>

                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-zinc-200 font-medium group-hover:text-white transition-colors">
                      Show me on the global leaderboard
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      {user.leaderboardOptIn !== false 
                        ? '✓ Your profile is visible. Others can see your rank and progress.' 
                        : '✗ Your profile is hidden. Only you can see your stats.'}
                    </div>
                  </div>
                </label>
              </div>
            )}
            <div>
              <div className="text-sm font-semibold text-white mb-2">Change password</div>
              <ChangePasswordForm notify={notify} onDone={() => setSettings(false)} />
            </div>
          </div>
        </Modal>
      )}
      {showProfile && (
        <ProfilePage 
          user={user} 
          onClose={() => setShowProfile(false)} 
          showNotification={notify} 
          setUser={onUserChange}
        />
      )}
    </div>
  );
};
