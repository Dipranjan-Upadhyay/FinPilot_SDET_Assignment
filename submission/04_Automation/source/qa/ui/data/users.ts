// Local demo credentials from the FinPilot README (assignment evaluation only).
// Override with QA_VIEWER_EMAIL / QA_VIEWER_PASSWORD / QA_ADMIN_EMAIL / QA_ADMIN_PASSWORD.
export type Role = 'viewer' | 'admin';

export const USERS: Record<Role, { email: string; password: string }> = {
  viewer: {
    email: process.env.QA_VIEWER_EMAIL ?? 'viewer@finpilot.test',
    password: process.env.QA_VIEWER_PASSWORD ?? 'Viewer#2026',
  },
  admin: {
    email: process.env.QA_ADMIN_EMAIL ?? 'admin@finpilot.test',
    password: process.env.QA_ADMIN_PASSWORD ?? 'Admin#2026',
  },
};
