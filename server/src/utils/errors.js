/** Error carrying an HTTP status and a stable machine-readable code. */
class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code || undefined;
  }
}

/** Express error handler: turns thrown errors into JSON responses. */
function errorHandler(err, _req, res, _next) {
  if (err.name === 'ValidationError') {
    const msg = Object.values(err.errors).map((e) => e.message).join(', ');
    return res.status(400).json({ error: msg });
  }
  if (err.code === 11000) return res.status(409).json({ error: 'Already exists', fields: err.keyValue });
  if (err.name === 'CastError') return res.status(400).json({ error: 'Invalid id' });
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status >= 500 ? 'Server error' : err.message, code: err.code });
}

module.exports = { HttpError, errorHandler };
