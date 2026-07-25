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

        // Start listening on port or unix socket for host compatibility
        const rawPort = config.port;
        const port = isNaN(Number(rawPort)) ? rawPort : Number(rawPort);

        const listenCb = () => {
            console.log(`WhatsApp Broadcast API running on ${typeof port === 'number' ? `http://0.0.0.0:${port}` : port}`);
            console.log(`Environment: ${config.nodeEnv}`);
        };

        if (typeof port === 'number') {
            server.listen(port, '0.0.0.0', listenCb);
        } else {
            server.listen(port, listenCb);
        }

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
