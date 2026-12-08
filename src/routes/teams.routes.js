const { Router } = require('express');
const authenticate = require('../middlewares/authenticate');
const requireRole = require('../middlewares/requireRole');
const c = require('../controllers/teams.controller');

const router = Router();
router.use(authenticate, requireRole('SUPERVISOR'));
router.get('/me', c.mine);
router.post('/me/invitations', c.createInvitation);
router.delete('/me/invitations/:id', c.revokeInvitation);
router.delete('/me/members/:id', c.removeMember);
module.exports = router;
