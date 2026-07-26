import { Router } from 'express';
import { auth, adminOnly } from '../middleware/auth.js';

const router = Router();

router.use(auth);
router.use(adminOnly);

router.get('/tenants', (req, res) => {
    res.json({ tenants: [] });
});

router.get('/users', (req, res) => {
    res.json({ users: [] });
});

export default router;
