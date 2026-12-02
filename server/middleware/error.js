class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const notFound = (req, res) => res.status(404).json({ message: 'Route not found' });

// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: Object.values(err.errors).map((e) => e.message).join(', ') });
  }
  if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid id' });
  if (err.code === 11000) return res.status(409).json({ message: 'Duplicate value: ' + Object.keys(err.keyValue).join(', ') });
  // Body-parser / framework errors: fixed, non-revealing messages (no parser internals or stack traces).
  if (err.type === 'entity.too.large') return res.status(413).json({ message: 'Payload too large' });
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) return res.status(400).json({ message: 'Invalid JSON body' });
  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status >= 500) {
    // Log server-side only; never send stack traces or internals to the client.
    console.error('Unhandled error:', process.env.NODE_ENV === 'production' ? err.name + ': ' + err.message : err);
    return res.status(status).json({ message: 'Server error' });
  }
  // Only errors we raised deliberately (HttpError) may expose their message.
  res.status(status).json({ message: err instanceof HttpError ? err.message : 'Bad request' });
};

module.exports = { HttpError, notFound, errorHandler };
