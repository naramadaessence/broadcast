import { createServer } from 'http';
import app from './app.js';
import config from './config.js';
import { initDatabase } from './database.js';
import { initModel } from './services/smartResponder.js';
import { initWebSocket } from './services/websocket.js';


const startServer = async () => {
    try {
        // Create HTTP server
        const server = createServer(app);

        // Initialize WebSocket
        initWebSocket(server);

        // Start listening on port or socket (dual-stack IPv4/IPv6 & socket compatible)
        const rawPort = config.port;
        const port = isNaN(Number(rawPort)) ? rawPort : Number(rawPort);

        server.listen(port, () => {
            console.log(`WhatsApp Broadcast API running on port/socket: ${port}`);
            console.log(`Environment: ${config.nodeEnv}`);
        });

        // Initialize database asynchronously to prevent hard process exit before server binds
        initDatabase().then(() => {
            console.log('[Server] Database initialization completed.');
            initModel().catch(err => console.error('[NLP Model] Pre-warm failed:', err.message));
        }).catch(err => {
            console.error('[Database] Connection failure during startup:', err.message);
        });
    } catch (error) {
        console.error('Failed to start server:', error);
    }
};

startServer();
