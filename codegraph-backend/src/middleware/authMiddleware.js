const { verifyAccessToken } = require('../services/authService');

function extractToken(req) {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme === 'Bearer' && token) {
    return token;
  }

  return null;
}

function requireAuth(req, res, next) {
  try {
    const token = extractToken(req);
    const user = verifyAccessToken(token);
    req.user = {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role || 'member'
    };
    return next();
  } catch (error) {
    const statusCode = error.statusCode || 401;
    return res.status(statusCode).json({
      error: error.message || 'Unauthorized'
    });
  }
}

function requireRoles(...allowedRoles) {
  const normalizedAllowed = new Set(allowedRoles.map((role) => String(role || '').trim().toLowerCase()));

  return (req, res, next) => {
    const currentRole = String(req.user?.role || '').trim().toLowerCase();
    if (normalizedAllowed.has(currentRole)) {
      return next();
    }

    return res.status(403).json({
      error: 'Forbidden: insufficient role permissions.'
    });
  };
}

module.exports = {
  requireAuth,
  requireRoles
};
