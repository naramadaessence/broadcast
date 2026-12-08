import { Router } from 'express';
import crypto from 'crypto';
import { initDatabase } from '../database.js';
import { runWelcomeReminders } from '../services/welcomeReminders.js';

const router = Router();

export function isValidCronSecret(provided, expected) {
    if (!provided || !expected) return false;
    const a = Buffer.from(String(provided));
    const b = Buffer.from(String(expected));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * GET|POST /api/v1/cron/welcome-reminders
 * Called every ~10 minutes by cron-job.org with header X-Cron-Secret: <CRON_SECRET>.
 */
router.all('/welcome-reminders', async (req, res) => {
    const expected = process.env.CRON_SECRET;
    if (!expected) return res.status(503).json({ error: 'CRON_SECRET is not configured' });
    if (!isValidCronSecret(req.headers['x-cron-secret'], expected)) {
        return res.status(401).json({ error: 'Invalid cron secret' });
    }

    try {
        await initDatabase();
        const summary = await runWelcomeReminders();
        res.json({ ok: true, ...summary });
    } catch (error) {
        console.error('[Cron] Welcome reminders failed:', error.message);
        res.status(500).json({ error: 'Welcome reminders failed' });
    }
});

export default router;
