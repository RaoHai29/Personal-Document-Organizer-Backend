const express = require('express');
let router = express.Router();
const {
  register,
  login,
  logout,
  resetPassword,
  getProfile,
  updateProfile
} = require('../Controllers/authController');

// Middleware to check if user is authenticated
const requireAuth = (req, res, next) => {
  if (!req.session.userId) {
    return res.status(401).json({
      success: false,
      message: 'Access denied. Please login first.'
    });
  }
  next();
};

// Middleware to check if user is NOT authenticated (for login/register)
const requireGuest = (req, res, next) => {
  if (req.session.userId) {
    return res.status(400).json({
      success: false,
      message: 'You are already logged in'
    });
  }
  next();
};

// @route   POST /api/auth/register
// @desc    Register new user
// @access  Public
router.post('/register', requireGuest, register);

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
router.post('/login', requireGuest, login);

// @route   POST /api/auth/logout
// @desc    Logout user
// @access  Private
router.post('/logout', requireAuth, logout);

// @route   POST /api/auth/reset-password
// @desc    Reset user password
// @access  Public
router.post('/reset-password', resetPassword);

// @route   GET /api/auth/profile
// @desc    Get current user profile
// @access  Private
router.get('/profile', requireAuth, getProfile);

// @route   PUT /api/auth/profile
// @desc    Update user profile
// @access  Private
router.put('/profile', requireAuth, updateProfile);

// @route   GET /api/auth/check
// @desc    Check authentication status
// @access  Public
router.get('/check', (req, res) => {
  res.json({
    success: true,
    authenticated: !!req.session.userId,
    userId: req.session.userId || null
  });
});

module.exports = router;