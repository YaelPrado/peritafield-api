const { Router } = require('express');
const authenticate = require('../middlewares/authenticate');
const requireRole = require('../middlewares/requireRole');
const c = require('../controllers/cases.controller');

const router = Router();
router.post('/:id/analyses', authenticate, requireRole('ANALYST'), c.registerAnalysis);
module.exports = router;
