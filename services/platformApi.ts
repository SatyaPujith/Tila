// Client for the multi-college platform endpoints (roles, colleges, questions,
// assessments, materials, leaderboards). All permission checks happen on the server;
// the UI only hides what a role can't use.
import { apiService } from './apiService';

const q = (params: Record<string, any> = {}) => {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '');
  return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString()}` : '';
};
const get = (url: string, params?: Record<string, any>) => apiService.call('GET', url + q(params));
const post = (url: string, body?: any) => apiService.call('POST', url, body ?? {});
const put = (url: string, body?: any) => apiService.call('PUT', url, body ?? {});
const patch = (url: string, body?: any) => apiService.call('PATCH', url, body ?? {});
const del = (url: string) => apiService.call('DELETE', url);

export type Role = 'super_admin' | 'college_admin' | 'lecturer' | 'student';
export type Audience = { departments: string[]; batches: string[] };
export type CustomTest = { input: string; expectedOutput?: string };

export const platformApi = {
  health: () => get('/health'),
  invitation: (token: string) => get(`/auth/invitation/${encodeURIComponent(token)}`),
  changePassword: (currentPassword: string, password: string) => apiService.updateProfile('', password, currentPassword),
  setLeaderboardOptIn: (leaderboardOptIn: boolean) => put('/auth/update-profile', { leaderboardOptIn }),

  admin: {
    overview: () => get('/admin/overview'),
    colleges: () => get('/admin/colleges'),
    college: (id: string) => get(`/admin/colleges/${id}`),
    createCollege: (body: any) => post('/admin/colleges', body),
    updateCollege: (id: string, body: any) => patch(`/admin/colleges/${id}`, body),
    createCollegeAdmin: (id: string, body: { name: string; email: string }) => post(`/admin/colleges/${id}/admins`, body),
    inviteCollegeAdmin: (id: string, body: { email?: string }) => post(`/admin/colleges/${id}/admin-invitations`, body),
    users: (params: any) => get('/admin/users', params),
    usage: () => get('/admin/usage'),
    audit: (params?: any) => get('/admin/audit', params),
  },

  college: {
    profile: () => get('/college/profile'),
    updateProfile: (body: any) => patch('/college/profile', body),
    users: (params?: any) => get('/college/users', params),
    createLecturer: (body: any) => post('/college/lecturers', body),
    createStudent: (body: any) => post('/college/students', body),
    importStudents: (csv: string, dryRun: boolean) => post('/college/students/import', { csv, dryRun }),
    updateUser: (id: string, body: any) => patch(`/college/users/${id}`, body),
    resetPassword: (id: string) => post(`/college/users/${id}/reset-password`),
    invitations: () => get('/college/invitations'),
    createInvitation: (body: any) => post('/college/invitations', body),
    revokeInvitation: (id: string) => del(`/college/invitations/${id}`),
    analytics: () => get('/college/analytics'),
  },

  questions: {
    topics: () => get('/questions/topics'),
    practice: (params: any) => get('/questions/practice', params),
    manage: (params: any) => get('/questions/manage', params),
    get: (id: string) => get(`/questions/${id}`),
    create: (body: any) => post('/questions', body),
    update: (id: string, body: any) => put(`/questions/${id}`, body),
    setTests: (id: string, tests: any[]) => put(`/questions/${id}/tests`, { tests }),
    validate: (id: string) => post(`/questions/${id}/validate`),
    approve: (id: string) => post(`/questions/${id}/approve`),
    publish: (id: string, body: { audience?: Audience; publishAt?: string | null; publishUntil?: string | null }) => post(`/questions/${id}/publish`, body),
    unpublish: (id: string) => post(`/questions/${id}/unpublish`),
    archive: (id: string) => post(`/questions/${id}/archive`),
    remove: (id: string) => del(`/questions/${id}`),
    bulk: (questions: any[]) => post('/questions/bulk', { questions }),
    bulkAction: (body: { ids: string[]; action: 'approve' | 'publish' | 'unpublish' | 'archive' | 'delete'; audience?: Audience; publishAt?: string | null; publishUntil?: string | null }) =>
      post('/questions/bulk-action', body),
    generate: (body: { topic: string; difficulty: string; instructions?: string; count?: number }) => post('/questions/generate', body),
    bookmark: (id: string) => post(`/questions/${id}/bookmark`),
    unbookmark: (id: string) => del(`/questions/${id}/bookmark`),
  },

  submissions: {
    run: (body: { questionId: string; language: string; code: string; customTests?: CustomTest[] }) => post('/submissions/run', body),
    submit: (body: { questionId: string; language: string; code: string }) => post('/submissions', body),
    history: (questionId?: string) => get('/submissions', { questionId }),
  },

  student: {
    dashboard: () => get('/student/dashboard'),
    progress: () => get('/student/progress'),
  },

  assessments: {
    manage: () => get('/assessments/manage'),
    create: (body: any) => post('/assessments', body),
    get: (id: string) => get(`/assessments/${id}`),
    update: (id: string, body: any) => put(`/assessments/${id}`, body),
    publish: (id: string) => post(`/assessments/${id}/publish`),
    unpublish: (id: string) => post(`/assessments/${id}/unpublish`),
    remove: (id: string) => del(`/assessments/${id}`),
    releaseResults: (id: string) => post(`/assessments/${id}/release-results`),
    attempts: (id: string) => get(`/assessments/${id}/attempts`),
    attemptDetail: (id: string, attemptId: string) => get(`/assessments/${id}/attempts/${attemptId}`),
    reevaluate: (id: string, attemptId: string) => post(`/assessments/${id}/attempts/${attemptId}/reevaluate`),
    analytics: (id: string) => get(`/assessments/${id}/analytics`),
    available: () => get('/assessments/available'),
    start: (id: string, environment?: any) => post(`/assessments/${id}/start`, { environment }),
    attempt: (attemptId: string) => get(`/assessments/attempts/${attemptId}`),
    saveAnswer: (attemptId: string, body: { questionId: string; language: string; code: string }) => put(`/assessments/attempts/${attemptId}/answer`, body),
    run: (attemptId: string, body: { questionId: string; language: string; code: string; customTests?: CustomTest[] }) => post(`/assessments/attempts/${attemptId}/run`, body),
    activity: (attemptId: string, type: string, detail = '') => post(`/assessments/attempts/${attemptId}/activity`, { type, detail }),
    submit: (attemptId: string) => post(`/assessments/attempts/${attemptId}/submit`),
  },

  materials: {
    list: (mine = false) => get('/materials', { mine: mine ? 'true' : undefined }),
    get: (id: string) => get(`/materials/${id}`),
    create: (body: any) => post('/materials', body),
    update: (id: string, body: any) => put(`/materials/${id}`, body),
    generate: (body: { topic: string; type: string; instructions?: string }) => post('/materials/generate', body),
    approve: (id: string) => post(`/materials/${id}/approve`),
    publish: (id: string, audience: Audience) => post(`/materials/${id}/publish`, { audience }),
    unpublish: (id: string) => post(`/materials/${id}/unpublish`),
    remove: (id: string) => del(`/materials/${id}`),
  },

  leaderboard: {
    global: () => get('/leaderboard/global'),
    college: (params?: any) => get('/leaderboard/college', params),
    assessment: (id: string) => get(`/leaderboard/assessment/${id}`),
    collegeExport: (params?: { department?: string; batch?: string; collegeId?: string }) => get('/leaderboard/college/export', params),
  },

  media: {
    upload: (data: string) => apiService.callQuiet('POST', '/media', { data }) as Promise<{ key: string; url: string }>,
  },

  globalBank: (params: { topic?: string; search?: string; difficulty?: string; source?: string; status?: string; page?: number; limit?: number }) => get('/global-bank', params),

  codeforces: {
    problems: (params: { search?: string; tag?: string; difficulty?: string; minRating?: number; maxRating?: number; status?: string; page?: number; limit?: number }) => get('/codeforces/problems', params),
    tags: () => get('/codeforces/tags'),
    me: (refresh?: boolean) => get('/codeforces/me', refresh ? { refresh: 1 } : undefined),
    setHandle: (handle: string) => put('/codeforces/handle', { handle }),
    unlink: () => del('/codeforces/handle'),
  },

  ai: {
    convertCode: (body: { code: string; from: string; to: string; mode: 'script' | 'function' }) =>
      apiService.callQuiet('POST', '/ai/convert-code', body) as Promise<{ code: string }>,
  },
};
