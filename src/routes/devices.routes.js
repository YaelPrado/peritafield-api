const { Router } = require('express');
const authenticate = require('../middlewares/authenticate');
const c = require('../controllers/contact.controller');

const router = Router();
router.post('/', authenticate, c.registerDevice);
router.delete('/:token', authenticate.lenient, c.unregisterDevice);
module.exports = router;
