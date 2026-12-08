const { Router } = require('express');
const authenticate = require('../middlewares/authenticate');
const requireRole = require('../middlewares/requireRole');
const auth = require('../controllers/auth.controller');
const teams = require('../controllers/teams.controller');

const router = Router();
router.get('/me', authenticate, auth.me);
router.get('/', authenticate, requireRole('SUPERVISOR'), teams.listUsers);
module.exports = router;
