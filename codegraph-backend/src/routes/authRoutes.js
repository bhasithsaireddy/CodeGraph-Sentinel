const express = require('express');
const {
  registerUser,
  authenticateUser,
  listUsers,
  updateUserRole
} = require('../services/authService');
const { requireAuth, requireRoles } = require('../middleware/authMiddleware');
const { incrementCounter } = require('../services/metricsService');

const router = express.Router();

router.post('/register', async (req, res, next) => {
  try {
    const { email, password, name } = req.body || {};
    const result = await registerUser({ email, password, name });
    incrementCounter('codegraph_auth_registrations_total', {
      status: 'success'
    });

    return res.status(201).json({
      success: true,
      ...result
    });
  } catch (error) {
    incrementCounter('codegraph_auth_registrations_total', {
      status: 'error'
    });
    return next(error);
  }
});

router.post('/login', async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    const result = await authenticateUser({ email, password });
    incrementCounter('codegraph_auth_logins_total', {
      status: 'success'
    });

    return res.json({
      success: true,
      ...result
    });
  } catch (error) {
    incrementCounter('codegraph_auth_logins_total', {
      status: 'error'
    });
    return next(error);
  }
});

router.get('/me', requireAuth, (req, res) => {
  return res.json({
    success: true,
    user: req.user
  });
});

router.get('/users', requireAuth, requireRoles('admin'), async (req, res, next) => {
  try {
    const users = await listUsers();
    return res.json({
      success: true,
      users
    });
  } catch (error) {
    return next(error);
  }
});

router.patch('/users/:userId/role', requireAuth, requireRoles('admin'), async (req, res, next) => {
  try {
    const { userId } = req.params;
    const { role } = req.body || {};
    const user = await updateUserRole(userId, role);

    return res.json({
      success: true,
      user
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
