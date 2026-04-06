const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const USERS_DATA_PATH = path.join(__dirname, '..', 'data', 'users.json');
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '12h';
const VALID_ROLES = new Set(['admin', 'member', 'viewer']);
const DEFAULT_NEW_USER_ROLE = normalizeRole(process.env.DEFAULT_NEW_USER_ROLE, 'member');

let usersCache = null;
let writeQueue = Promise.resolve();

function normalizeRole(role, fallback = 'member') {
  const normalized = String(role || '').trim().toLowerCase();
  if (VALID_ROLES.has(normalized)) {
    return normalized;
  }

  return fallback;
}

function countAdmins(users) {
  return users.filter((user) => user.role === 'admin').length;
}

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  const isProduction = String(process.env.NODE_ENV || '').toLowerCase() === 'production';

  if (!secret && !isProduction) {
    return 'dev_only_jwt_secret_change_before_production';
  }

  if (!secret || secret.length < 16) {
    const error = new Error('JWT_SECRET must be configured with at least 16 characters.');
    error.statusCode = 500;
    throw error;
  }

  return secret;
}

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function createId() {
  return `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function ensureDataFile() {
  const dir = path.dirname(USERS_DATA_PATH);
  await fs.promises.mkdir(dir, { recursive: true });

  try {
    await fs.promises.access(USERS_DATA_PATH, fs.constants.F_OK);
  } catch {
    await fs.promises.writeFile(USERS_DATA_PATH, '[]', 'utf8');
  }
}

async function loadUsers() {
  if (usersCache) {
    return usersCache;
  }

  await ensureDataFile();
  const raw = await fs.promises.readFile(USERS_DATA_PATH, 'utf8');

  try {
    const parsed = JSON.parse(raw);
    usersCache = Array.isArray(parsed) ? parsed : [];
  } catch {
    usersCache = [];
  }

  let didMutate = false;
  usersCache = usersCache.map((user, index) => {
    const inferredDefault = index === 0 ? 'admin' : DEFAULT_NEW_USER_ROLE;
    const role = normalizeRole(user.role, inferredDefault);

    if (user.role !== role) {
      didMutate = true;
    }

    return {
      ...user,
      role
    };
  });

  if (usersCache.length > 0 && countAdmins(usersCache) === 0) {
    usersCache[0].role = 'admin';
    didMutate = true;
  }

  if (didMutate) {
    await queueWriteUsers(usersCache);
  }

  return usersCache;
}

function queueWriteUsers(nextUsers) {
  writeQueue = writeQueue.then(async () => {
    await ensureDataFile();
    await fs.promises.writeFile(USERS_DATA_PATH, JSON.stringify(nextUsers, null, 2), 'utf8');
  });

  return writeQueue;
}

function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt
  };
}

function createAccessToken(user) {
  const payload = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: normalizeRole(user.role, 'member')
  };

  return jwt.sign(payload, getJwtSecret(), {
    expiresIn: JWT_EXPIRES_IN
  });
}

async function registerUser({ email, password, name }) {
  const normalizedEmail = normalizeEmail(email);
  const trimmedName = String(name || '').trim();
  const rawPassword = String(password || '');

  if (!normalizedEmail || !normalizedEmail.includes('@')) {
    const error = new Error('A valid email is required.');
    error.statusCode = 400;
    throw error;
  }

  if (rawPassword.length < 8) {
    const error = new Error('Password must be at least 8 characters.');
    error.statusCode = 400;
    throw error;
  }

  if (!trimmedName) {
    const error = new Error('Name is required.');
    error.statusCode = 400;
    throw error;
  }

  const users = await loadUsers();
  const existing = users.find((item) => item.email === normalizedEmail);
  if (existing) {
    const error = new Error('An account with this email already exists.');
    error.statusCode = 409;
    throw error;
  }

  const assignedRole = users.length === 0 ? 'admin' : DEFAULT_NEW_USER_ROLE;

  const passwordHash = await bcrypt.hash(rawPassword, 10);
  const nextUser = {
    id: createId(),
    email: normalizedEmail,
    name: trimmedName,
    role: assignedRole,
    passwordHash,
    createdAt: new Date().toISOString()
  };

  users.push(nextUser);
  await queueWriteUsers(users);

  const token = createAccessToken(nextUser);
  return {
    user: toPublicUser(nextUser),
    token
  };
}

async function authenticateUser({ email, password }) {
  const normalizedEmail = normalizeEmail(email);
  const rawPassword = String(password || '');

  if (!normalizedEmail || !rawPassword) {
    const error = new Error('Email and password are required.');
    error.statusCode = 400;
    throw error;
  }

  const users = await loadUsers();
  const user = users.find((item) => item.email === normalizedEmail);

  if (!user) {
    const error = new Error('Invalid email or password.');
    error.statusCode = 401;
    throw error;
  }

  const matches = await bcrypt.compare(rawPassword, user.passwordHash);
  if (!matches) {
    const error = new Error('Invalid email or password.');
    error.statusCode = 401;
    throw error;
  }

  const token = createAccessToken(user);
  return {
    user: toPublicUser(user),
    token
  };
}

function verifyAccessToken(token) {
  if (!token) {
    const error = new Error('Missing access token.');
    error.statusCode = 401;
    throw error;
  }

  try {
    return jwt.verify(token, getJwtSecret());
  } catch {
    const error = new Error('Invalid or expired access token.');
    error.statusCode = 401;
    throw error;
  }
}

async function listUsers() {
  const users = await loadUsers();
  return users.map((user) => toPublicUser(user));
}

async function updateUserRole(userId, role) {
  const normalizedUserId = String(userId || '').trim();
  const normalizedRole = normalizeRole(role, '');

  if (!normalizedUserId) {
    const error = new Error('userId is required.');
    error.statusCode = 400;
    throw error;
  }

  if (!VALID_ROLES.has(normalizedRole)) {
    const error = new Error('role must be one of admin, member, or viewer.');
    error.statusCode = 400;
    throw error;
  }

  const users = await loadUsers();
  const target = users.find((item) => item.id === normalizedUserId);

  if (!target) {
    const error = new Error(`No user found for id ${normalizedUserId}`);
    error.statusCode = 404;
    throw error;
  }

  if (target.role === 'admin' && normalizedRole !== 'admin') {
    const adminCount = countAdmins(users);
    if (adminCount <= 1) {
      const error = new Error('Cannot remove admin role from the last admin user.');
      error.statusCode = 400;
      throw error;
    }
  }

  target.role = normalizedRole;
  await queueWriteUsers(users);
  return toPublicUser(target);
}

module.exports = {
  registerUser,
  authenticateUser,
  verifyAccessToken,
  toPublicUser,
  listUsers,
  updateUserRole,
  VALID_ROLES
};
