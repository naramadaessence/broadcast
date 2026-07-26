import jwt from 'jsonwebtoken';
import config from '../config.js';

// Misconfiguration must never be mistaken for a valid session. config.jwtSecret is
// null in production when JWT_SECRET is missing, a placeholder, or too short; with
// no key to verify against, every request is rejected rather than let through.
export const authIsConfigured = () => Boolean(config.jwtSecret);

const NOT_CONFIGURED = { error: 'Server authentication is not configured. Set JWT_SECRET.' };

export const auth = async (req, res, next) => {
    if (!authIsConfigured()) return res.status(503).json(NOT_CONFIGURED);

    const authHeader = req.headers.authorization;
    if (!authHeader) return res.status(401).json({ error: 'Authorization header required' });

    const parts = authHeader.split(' ');
    if (parts.length !== 2 || parts[0] !== 'Bearer') {
        return res.status(401).json({ error: 'Invalid authorization format' });
    }

    const token = parts[1];
    try {
        const decoded = jwt.verify(token, config.jwtSecret);
        req.user = decoded;
        next();
    } catch (error) {
        return res.status(401).json({ error: 'Invalid token' });
    }
};

export const adminOnly = (req, res, next) => {
    if (req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    next();
};

export const generateToken = (userId, email, role) => {
    if (!authIsConfigured()) {
        throw new Error('JWT_SECRET is not configured; refusing to issue a token.');
    }
    return jwt.sign(
        { userId, email, role },
        config.jwtSecret,
        { expiresIn: config.jwtExpiration }
    );
};
