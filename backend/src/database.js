import mongoose from 'mongoose';
import config from './config.js';

let initialized = false;
let connecting = null;
const LOCAL_MONGO_URI = 'mongodb://127.0.0.1:27017/narmada_broadcast_dev';

export function resolveMongoUri(env = process.env, appConfig = config) {
    const uri = env.MONGO_URI || appConfig.mongoUri;
    if (uri) return uri;

    if (env.NODE_ENV === 'production' || env.VERCEL) {
        // Never silently fall back to localhost in production: there is no local
        // MongoDB on Vercel or Hostinger, so the app would boot "successfully"
        // while every query failed. Throwing is safe here because initDatabase()
        // is only ever called inside a .catch(), so the process still binds its
        // port and the reason stays visible in the logs and /health.
        throw new Error('MONGO_URI is required in production. Set it in your hosting environment variables.');
    }

    return LOCAL_MONGO_URI;
}

const initDatabase = async () => {
    if (initialized) return;
    try {
        // Memoize the in-flight attempt. app.js and server.js both call this
        // during startup, and mongoose resolves a second concurrent connect()
        // in milliseconds while the first is still selecting a server — so this
        // used to log "connected successfully" long before the real attempt
        // failed, which makes a broken deploy look like a healthy one.
        if (!connecting) {
            connecting = mongoose.connect(resolveMongoUri());
            connecting.catch(() => { connecting = null; });
        }

        await connecting;

        if (!initialized) {
            initialized = true;
            console.log('MongoDB connected successfully');
        }
    } catch (error) {
        console.error('Database connection error:', error);
        throw error;
    }
};

export const query = async () => [];
export const get = async () => null;
export const run = async () => ({ changes: 0, lastInsertRowid: 0 });
export const getTenantById = async () => null;
export const getTenantBySlug = async () => null;

export function getDbStatus() {
    const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
    return {
        initialized,
        state: states[mongoose.connection.readyState] || 'unknown',
        readyState: mongoose.connection.readyState,
    };
}

export { initDatabase };
export default { initDatabase, getDbStatus, query, get, run, getTenantById, getTenantBySlug };
