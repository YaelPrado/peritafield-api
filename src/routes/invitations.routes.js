const { Router } = require('express');
const authLimiter = require('../middlewares/authLimiter');
const c = require('../controllers/teams.controller');

const router = Router();
// Pública (se consulta antes de tener cuenta). Los intentos fallidos cuentan para frenar la adivinación de códigos.
router.get('/:code', authLimiter, c.previewInvitation);
module.exports = router;
