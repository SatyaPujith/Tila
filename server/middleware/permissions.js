// Explicit permission scopes per role. Routes check permissions, not role names,
// so changing what a role can do only needs an edit here.

export const PERMISSIONS = {
  super_admin: ['*'],
  college_admin: [
    'college:profile:manage',
    'college:users:manage',
    'college:lecturers:manage',
    'analytics:college:read',
    'questions:read:college',
    'assessments:read:college',
    'materials:read',
    'leaderboard:read',
    'community:use'
  ],
  lecturer: [
    'questions:create',
    'questions:generate',
    'questions:publish',
    'questions:read:college',
    'assessments:create',
    'assessments:publish',
    'materials:create',
    'materials:generate',
    'materials:publish',
    'materials:read',
    'analytics:cohort:read',
    'practice:use',
    'ai:tutor',
    'leaderboard:read',
    'community:use'
  ],
  student: [
    'practice:use',
    'assessments:attempt',
    'materials:read',
    'progress:read',
    'ai:tutor',
    'leaderboard:read',
    'community:use'
  ]
};

export const hasPermission = (role, permission) => {
  const granted = PERMISSIONS[role] || [];
  return granted.includes('*') || granted.includes(permission);
};

// Usage: router.post('/', authMiddleware, authorize('questions:create'), handler)
// Passing several permissions means "any of these".
export const authorize = (...permissions) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (permissions.some((p) => hasPermission(req.user.role, p))) return next();
  return res.status(403).json({ error: 'You do not have permission to do this' });
};

// College-scoped routes: the caller must belong to a college (super admins may pass
// ?collegeId= to act on a specific college). Sets req.tenantId.
export const requireCollege = (req, res, next) => {
  if (req.user.role === 'super_admin') {
    const requested = req.query.collegeId || req.body?.collegeId;
    if (!requested) return res.status(400).json({ error: 'collegeId is required for super admin requests' });
    req.tenantId = String(requested);
    return next();
  }
  if (!req.user.collegeId) {
    return res.status(403).json({ error: 'This feature is only available to college members' });
  }
  req.tenantId = req.user.collegeId;
  next();
};

// Feature flag check against the caller's college entitlements.
// Users without a college (independent learners) get the defaults passed in.
export const requireFeature = (feature, { allowWithoutCollege = false } = {}) => (req, res, next) => {
  if (req.user?.role === 'super_admin') return next();
  if (!req.college) {
    return allowWithoutCollege ? next() : res.status(403).json({ error: 'This feature is not enabled' });
  }
  if (req.college.features?.[feature] === false) {
    return res.status(403).json({ error: 'This feature is not enabled for your college' });
  }
  next();
};
