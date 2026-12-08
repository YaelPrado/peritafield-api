const { Router } = require('express');
const authLimiter = require('../middlewares/authLimiter');
const authenticate = require('../middlewares/authenticate');
const c = require('../controllers/auth.controller');

const router = Router();
router.post('/register', authLimiter.registerLimiter, c.register);
router.post('/login', authLimiter, c.login);
router.post('/join', authLimiter, c.join);
router.post('/refresh', authLimiter, c.refresh);
router.post('/logout', authenticate.lenient, c.logout);
router.get('/me', authenticate, c.me);
module.exports = router;
