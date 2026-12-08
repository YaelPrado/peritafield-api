const { Router } = require('express');
const authenticate = require('../middlewares/authenticate');
const c = require('../controllers/files.controller');

const router = Router();
router.get('/:id', authenticate, c.download);
module.exports = router;
