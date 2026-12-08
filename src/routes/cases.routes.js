const { Router } = require('express');
const authenticate = require('../middlewares/authenticate');
const requireRole = require('../middlewares/requireRole');
const loadCase = require('../middlewares/loadCase');
const upload = require('../middlewares/upload');
const c = require('../controllers/cases.controller');

const router = Router();
router.use(authenticate);

// Lectura: cada rol ve lo suyo (perito: sus expedientes; supervisor: los del equipo; analista: los asignados).
router.get('/', c.list);
router.get('/:id', c.get);

// Perito
router.post('/', requireRole('EXPERT'), c.create);
router.post('/:id/close', requireRole('EXPERT'), c.close);
router.post('/:id/evidences', requireRole('EXPERT'), loadCase, upload, c.createEvidence);

// Supervisor
router.post('/:id/assignments', requireRole('SUPERVISOR'), c.assign);
router.post('/:id/conclude', requireRole('SUPERVISOR'), c.conclude);

// Analista
router.post('/:id/deliver', requireRole('ANALYST'), c.deliver);
module.exports = router;
