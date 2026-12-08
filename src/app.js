const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const { pool } = require('./repositories/database');
const requestLogger = require('./middlewares/requestLogger');
const notFound = require('./middlewares/notFound');
const errorHandler = require('./middlewares/errorHandler');

const app = express();
app.set('trust proxy', config.trustProxy);
app.disable('x-powered-by');
app.use(helmet());
if (config.logRequests) app.use(requestLogger);
app.use(express.json({ limit: '100kb' }));

const api = express.Router();
api.get('/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ status: 'ok' });
  } catch {
    res.status(503).json({ status: 'db_unavailable' });
  }
});
api.use('/auth', require('./routes/auth.routes'));
api.use('/users', require('./routes/users.routes'));
api.use('/teams', require('./routes/teams.routes'));
api.use('/invitations', require('./routes/invitations.routes'));
api.use('/cases', require('./routes/cases.routes'));
api.use('/evidences', require('./routes/evidences.routes'));
api.use('/contact', require('./routes/contact.routes'));
api.use('/devices', require('./routes/devices.routes'));
api.use('/files', require('./routes/files.routes'));

// Las mismas rutas responden con y sin el prefijo /api (README: POST /auth/login o POST /api/auth/login).
app.use('/api', api);
app.use('/', api);

app.use(notFound);
app.use(errorHandler);
module.exports = app;
