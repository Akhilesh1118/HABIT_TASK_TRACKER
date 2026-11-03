import express, { type Request, type Response } from 'express';
import bcrypt from 'bcryptjs';
import { dbService } from '../services/dbService.ts';
import { requireAdmin, verifyRequestAuth } from '../middleware/authMiddleware.ts';

export const adminRouter = express.Router();

// Helper to extract admin email & ip
function getAdminContext(req: Request) {
  const user = req.user || verifyRequestAuth(req);
  const adminEmail = user?.email || 'admin@tasktracker.internal';
  const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0].trim() || req.ip || '127.0.0.1';
  return { adminEmail, ip };
}

// All /api/admin routes require administrator authorization
adminRouter.use(requireAdmin);

// 1. GET /api/admin/metrics - System Telemetry & Aggregated KPI Counters
adminRouter.get('/metrics', (_req: Request, res: Response) => {
  try {
    const metrics = dbService.getSystemMetrics();
    res.json({ success: true, metrics });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to fetch system metrics' });
  }
});

// 2. GET /api/admin/users - User Directory & Activity
adminRouter.get('/users', (_req: Request, res: Response) => {
  try {
    const users = dbService.getAdminUserList();
    res.json({ success: true, users });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to list users' });
  }
});

// 3. PATCH /api/admin/users/:userId/role - Change User Role (Admin / Student)
adminRouter.patch('/users/:userId/role', (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { role } = req.body || {};
    if (role !== 'admin' && role !== 'user') {
      return res.status(400).json({ success: false, error: 'Invalid role. Must be "admin" or "user".' });
    }
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.updateUserRole(userId, role, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    res.json({ success: true, message: `User role updated to ${role}.` });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update user role' });
  }
});

// 4. PATCH /api/admin/users/:userId/status - Deactivate / Reactivate User
adminRouter.patch('/users/:userId/status', (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { isDeactivated } = req.body || {};
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.adminToggleUserStatus(userId, Boolean(isDeactivated), adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    res.json({
      success: true,
      message: `User account has been ${isDeactivated ? 'suspended' : 'reactivated'}.`,
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update user status' });
  }
});

// 5. POST /api/admin/users/:userId/reset-password - Direct Password Override
adminRouter.post('/users/:userId/reset-password', async (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { newPassword } = req.body || {};
    if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
      return res.status(400).json({ success: false, error: 'New password must be at least 6 characters.' });
    }
    const newHash = await bcrypt.hash(newPassword, 12);
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.adminResetUserPassword(userId, newHash, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    res.json({ success: true, message: 'Password has been reset successfully.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to reset password' });
  }
});

// 6. DELETE /api/admin/users/:userId - Delete User Account
adminRouter.delete('/users/:userId', (req: Request, res: Response) => {
  try {
    const { userId } = req.params;
    const { adminEmail, ip } = getAdminContext(req);
    const user = dbService.findUserById(userId);
    const ok = dbService.deleteUserById(userId);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }
    dbService.logAudit(
      adminEmail,
      'DELETE_USER_PERMANENT',
      `Permanently deleted user: ${user?.email || userId}`,
      ip
    );
    res.json({ success: true, message: 'User account and associated data deleted.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete user' });
  }
});

// 7. GET & POST /api/admin/flow-settings - Project Flow & Feature Switches
adminRouter.get('/flow-settings', (_req: Request, res: Response) => {
  try {
    const flowSettings = dbService.getSystemFlowSettings();
    res.json({ success: true, flowSettings });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to fetch flow settings' });
  }
});

adminRouter.post('/flow-settings', (req: Request, res: Response) => {
  try {
    const { adminEmail, ip } = getAdminContext(req);
    const updated = dbService.updateSystemFlowSettings(req.body || {}, adminEmail, ip);
    res.json({ success: true, flowSettings: updated });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update flow settings' });
  }
});

// 8. Announcements API
adminRouter.get('/announcements', (_req: Request, res: Response) => {
  try {
    const announcements = dbService.getAnnouncements(false);
    res.json({ success: true, announcements });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get announcements' });
  }
});

adminRouter.post('/announcements', (req: Request, res: Response) => {
  try {
    const { title, message, type = 'info', pinned = false, active = true } = req.body || {};
    if (!title || !message) {
      return res.status(400).json({ success: false, error: 'Title and message are required.' });
    }
    const { adminEmail, ip } = getAdminContext(req);
    const created = dbService.createAnnouncement(
      {
        title: title.trim(),
        message: message.trim(),
        type,
        pinned: Boolean(pinned),
        active: Boolean(active),
        authorName: (req.user?.name || adminEmail.split('@')[0]) + ' (Admin)',
      },
      adminEmail,
      ip
    );
    res.status(201).json({ success: true, announcement: created });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to create announcement' });
  }
});

adminRouter.patch('/announcements/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.updateAnnouncement(id, req.body || {}, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    res.json({ success: true, message: 'Announcement updated.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update announcement' });
  }
});

adminRouter.delete('/announcements/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.deleteAnnouncement(id, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Announcement not found.' });
    }
    res.json({ success: true, message: 'Announcement deleted.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete announcement' });
  }
});

// 9. Curated Study Templates API
adminRouter.get('/templates', (_req: Request, res: Response) => {
  try {
    const templates = dbService.getCuratedTemplates(false);
    res.json({ success: true, templates });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get templates' });
  }
});

adminRouter.post('/templates', (req: Request, res: Response) => {
  try {
    const { title, description, targetDailyHours = 4, tags = [], recommendedHabits = [], recommendedTopics = [], isActive = true, id } = req.body || {};
    if (!title || !description) {
      return res.status(400).json({ success: false, error: 'Title and description are required.' });
    }
    const { adminEmail, ip } = getAdminContext(req);
    const saved = dbService.saveCuratedTemplate(
      {
        id,
        title: title.trim(),
        description: description.trim(),
        targetDailyHours: Number(targetDailyHours) || 4,
        tags: Array.isArray(tags) ? tags : [],
        recommendedHabits: Array.isArray(recommendedHabits) ? recommendedHabits : [],
        recommendedTopics: Array.isArray(recommendedTopics) ? recommendedTopics : [],
        isActive: Boolean(isActive),
      },
      adminEmail,
      ip
    );
    res.json({ success: true, template: saved });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to save template' });
  }
});

adminRouter.delete('/templates/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail, ip } = getAdminContext(req);
    const ok = dbService.deleteCuratedTemplate(id, adminEmail, ip);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Template not found.' });
    }
    res.json({ success: true, message: 'Template removed.' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete template' });
  }
});

// 10. System Audit Logs
adminRouter.get('/audit-logs', (_req: Request, res: Response) => {
  try {
    const auditLogs = dbService.getAuditLogs();
    res.json({ success: true, auditLogs });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get audit logs' });
  }
});

// 11. Admin Analytics & Time-Series Chart Data
adminRouter.get('/analytics', (req: Request, res: Response) => {
  try {
    const days = parseInt(req.query.days as string, 10) || 7;
    const analytics = dbService.getAdminAnalytics(days);
    res.json({ success: true, analytics });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to generate analytics' });
  }
});

// 12. Smart AI & Heuristic Flow Suggestions for Admin
adminRouter.get('/smart-suggestions', (_req: Request, res: Response) => {
  try {
    const suggestions = dbService.getAdminSmartSuggestions();
    res.json({ success: true, suggestions });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to generate suggestions' });
  }
});

adminRouter.post('/smart-suggestions/:id/dismiss', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    dbService.dismissSmartSuggestion(id);
    res.json({ success: true, message: 'Suggestion dismissed' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to dismiss suggestion' });
  }
});

// 13. Student Feedback & Suggestions Review
adminRouter.get('/student-suggestions', (_req: Request, res: Response) => {
  try {
    const suggestions = dbService.getStudentSuggestions();
    res.json({ success: true, suggestions });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to get student suggestions' });
  }
});

adminRouter.patch('/student-suggestions/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail } = getAdminContext(req);
    const ok = dbService.updateStudentSuggestion(id, req.body || {}, adminEmail);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Suggestion not found' });
    }
    res.json({ success: true, message: 'Suggestion updated' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to update suggestion' });
  }
});

adminRouter.delete('/student-suggestions/:id', (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { adminEmail } = getAdminContext(req);
    const ok = dbService.deleteStudentSuggestion(id, adminEmail);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Suggestion not found' });
    }
    res.json({ success: true, message: 'Suggestion deleted' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err?.message || 'Failed to delete suggestion' });
  }
});
