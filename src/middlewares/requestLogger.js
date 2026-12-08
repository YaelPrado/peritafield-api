// Registra método, ruta, código y duración. Nunca guarda cuerpos, cabeceras ni parámetros de la URL.
module.exports = function requestLogger(req, res, next) {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    const route = req.originalUrl.split('?')[0];
    console.log(`${new Date().toISOString()} ${req.method} ${route} ${res.statusCode} ${ms.toFixed(0)}ms${req.user ? ` usuario=${req.user.id}` : ''}`);
  });
  next();
};
