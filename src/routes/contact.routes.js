const { Router } = require('express');
const authenticate = require('../middlewares/authenticate');
const { contactLimiter } = require('../middlewares/authLimiter');
const c = require('../controllers/contact.controller');

const router = Router();
router.post('/', contactLimiter, authenticate.optional, c.send);
module.exports = router;
