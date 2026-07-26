// Config for WhatsApp Broadcast SaaS Platform
import dotenv from 'dotenv';
import path from 'path';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load environment variables — always try .env.production first, then .env as fallback
// dotenv won't override existing vars, so first-loaded wins
const envProd = path.join(__dirname, '..', '.env.production');
const envDefault = path.join(__dirname, '..', '.env');

dotenv.config({ path: envProd });
dotenv.config({ path: envDefault });

if (!process.env.DB_USER) {
    dotenv.config({ path: path.join(process.cwd(), '.env.production') });
    dotenv.config({ path: path.join(process.cwd(), '.env') });
}

console.log(`[CONFIG] NODE_ENV=${process.env.NODE_ENV} SUPER_ADMIN_EMAILS="${process.env.SUPER_ADMIN_EMAILS}"`);

// Long enough that a leaked or guessed value is not brute-forceable. Only enforced
// outside development, where a throwaway secret keeps local setup friction-free.
const MIN_JWT_SECRET_LENGTH = 32;
const DEV_ONLY_JWT_SECRET = 'development-only-insecure-jwt-secret';

export default {
    port: process.env.PORT || 3000,
    nodeEnv: process.env.NODE_ENV || 'development',
    mongoUri: process.env.MONGO_URI || '',

    // Legacy SQL-compatible config retained for old helper modules.
    db: {
        host: process.env.DB_HOST || 'localhost',
        port: parseInt(process.env.DB_PORT) || 3306,
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_NAME || 'whatsapp_saas',
    },

    // JWT
    // Production has no fallback secret on purpose. A committed default lets
    // anyone who can read this source mint valid admin tokens, which now guards
    // the order/contact data. Rather than throwing at import time — that would
    // kill the process before it binds a port, giving a 503 with no logs — this
    // resolves to null and the auth middleware refuses to issue or accept tokens.
    jwtSecret: (() => {
        const secret = process.env.JWT_SECRET;
        const rejected = new Set([
            'change-me-in-production',
            'narmada-broadcast-production-fallback-secret',
        ]);

        if (secret && !rejected.has(secret) && secret.length >= MIN_JWT_SECRET_LENGTH) {
            return secret;
        }

        const reason = !secret
            ? 'is not set'
            : rejected.has(secret)
                ? 'is a known placeholder value'
                : `is shorter than ${MIN_JWT_SECRET_LENGTH} characters`;

        if (process.env.NODE_ENV === 'production') {
            console.error(
                `[CONFIG] FATAL: JWT_SECRET ${reason}. Sign-in is disabled until it is set. ` +
                'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(64).toString(\'hex\'))"'
            );
            return null;
        }

        console.warn(`[CONFIG WARNING] JWT_SECRET ${reason}; falling back to a development-only secret.`);
        return DEV_ONLY_JWT_SECRET;
    })(),
    jwtExpiration: parseInt(process.env.JWT_EXPIRATION) || 86400,

    // CORS
    corsOrigins: process.env.CORS_ORIGINS?.split(',') || ['http://localhost:5173'],

    // App Domain (for tenant subdomain routing)
    appDomain: process.env.APP_DOMAIN || 'localhost',

    // Super Admin emails (platform owners)
    superAdminEmails: (() => {
        const envVal = process.env.SUPER_ADMIN_EMAILS;
        if (envVal) return envVal.split(',').map(e => e.trim());
        // Fallback: read directly from .env.production
        try {
            const envContent = readFileSync(path.join(__dirname, '..', '.env.production'), 'utf-8');
            const match = envContent.match(/^SUPER_ADMIN_EMAILS=(.+)$/m);
            if (match) {
                console.log('[CONFIG] Loaded SUPER_ADMIN_EMAILS from file fallback');
                return match[1].split(',').map(e => e.trim());
            }
        } catch {}
        return [];
    })(),
};
