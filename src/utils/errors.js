// Error propio de la API: lleva el código HTTP y un código estable que la app puede interpretar.
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

module.exports = {
  ApiError,
  // 400
  invalidData: (message) => new ApiError(400, 'INVALID_DATA', message),
  // 401
  notAuthenticated: () => new ApiError(401, 'NOT_AUTHENTICATED', 'Debes iniciar sesión.'),
  invalidToken: () => new ApiError(401, 'INVALID_TOKEN', 'La sesión no es válida.'),
  tokenExpired: () =>
    new ApiError(401, 'TOKEN_EXPIRED', 'La sesión expiró. Renueva el token o inicia sesión de nuevo.'),
  sessionClosed: () => new ApiError(401, 'SESSION_CLOSED', 'La sesión fue cerrada. Inicia sesión de nuevo.'),
  invalidRefresh: () =>
    new ApiError(401, 'INVALID_REFRESH', 'El token de renovación no es válido. Inicia sesión de nuevo.'),
  invalidCredentials: () =>
    new ApiError(401, 'INVALID_CREDENTIALS', 'Correo o contraseña incorrectos.'),
  // 403
  forbidden: () => new ApiError(403, 'FORBIDDEN', 'No tienes permiso para esta acción.'),
  notInTeam: () => new ApiError(403, 'NOT_IN_TEAM', 'Ya no formas parte de un equipo. Pide un código de invitación nuevo.'),
  // 404
  caseNotFound: () => new ApiError(404, 'CASE_NOT_FOUND', 'El expediente no existe.'),
  fileNotFound: () => new ApiError(404, 'FILE_NOT_FOUND', 'El archivo no existe.'),
  evidenceNotFound: () => new ApiError(404, 'EVIDENCE_NOT_FOUND', 'El indicio no existe.'),
  userNotFound: () => new ApiError(404, 'USER_NOT_FOUND', 'La persona no existe en tu equipo.'),
  teamItemNotFound: (what) => new ApiError(404, 'NOT_FOUND', `${what} no existe en tu equipo.`),
  inviteInvalid: () => new ApiError(404, 'INVITE_INVALID', 'Ese código no existe. Revísalo con tu supervisor.'),
  inviteExpired: () => new ApiError(410, 'INVITE_EXPIRED', 'Este código venció. Pide uno nuevo a tu supervisor.'),
  inviteRevoked: () => new ApiError(410, 'INVITE_REVOKED', 'Este código ya no está activo. Pide uno nuevo a tu supervisor.'),
  inviteExhausted: () => new ApiError(410, 'INVITE_EXHAUSTED', 'Este código ya no tiene lugares disponibles.'),
  // 409
  caseClosed: () =>
    new ApiError(409, 'CASE_CLOSED', 'El expediente está cerrado y ya no admite nuevos indicios.'),
  folioInUse: () => new ApiError(409, 'FOLIO_IN_USE', 'Ya existe un expediente tuyo con ese folio.'),
  emailInUse: () => new ApiError(409, 'EMAIL_IN_USE', 'Ese correo ya está registrado.'),
  invalidState: (message) =>
    new ApiError(409, 'INVALID_STATE', message || 'Esta acción ya no es posible en el estado actual del expediente.'),
  alreadyInTeam: () => new ApiError(409, 'ALREADY_IN_TEAM', 'Tu cuenta ya pertenece a un equipo.'),
  alreadyAssigned: () => new ApiError(409, 'ALREADY_ASSIGNED', 'Ese analista ya está asignado a este expediente.'),
  pendingDeliveries: (names) =>
    new ApiError(409, 'PENDING_DELIVERIES', `Faltan entregas de: ${names.join(', ')}.`),
  inviteLimit: () => new ApiError(409, 'INVITE_LIMIT', 'Ya hay demasiados códigos activos. Revoca alguno e inténtalo de nuevo.'),
  idInUse: () => new ApiError(409, 'ID_IN_USE', 'Ese identificador ya está en uso.'),
  // 413 / 415 / 422
  fileTooLarge: (message) => new ApiError(413, 'FILE_TOO_LARGE', message),
  unsupportedFile: (message) => new ApiError(415, 'UNSUPPORTED_FILE_TYPE', message),
  hashMismatch: (message) => new ApiError(422, 'HASH_MISMATCH', message),
};
