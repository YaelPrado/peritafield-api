const rateLimit = require('express-rate-limit');
const config = require('../config');
const { ApiError } = require('../utils/errors');

// Frena la adivinación de contraseñas: solo cuentan los intentos fallidos.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.authAttemptsLimit,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res, next) =>
    next(new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.')),
});

// Registro: cuenta todas las peticiones (también las exitosas) para frenar altas masivas.
const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res, next) =>
    next(new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Demasiados registros desde esta red. Inténtalo más tarde.')),
});

module.exports = authLimiter;
module.exports.registerLimiter = registerLimiter;

// Contáctame: evita que alguien llene la bandeja de mensajes.
const contactLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: (req, res, next) =>
    next(new ApiError(429, 'TOO_MANY_ATTEMPTS', 'Demasiados mensajes. Inténtalo más tarde.')),
});
module.exports.contactLimiter = contactLimiter;
