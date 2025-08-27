const User = require('../models/User');

// @desc    Protect routes - check if user is authenticated
const requireAuth = async (req, res, next) => {
  try {
    // Check if user session exists
    if (!req.session || !req.session.userId) {
      return res.status(401).json({
        success: false,
        message: 'Access denied. Please login first.'
      });
    }

    // Verify user still exists in database
    const user = await User.findById(req.session.userId).select('-password');
    
    if (!user) {
      req.session.destroy(); // Clear invalid session
      return res.status(401).json({
        success: false,
        message: 'User not found. Please login again.'
      });
    }

    // Check if user is active
    if (!user.isActive) {
      req.session.destroy(); // Clear session for inactive user
      return res.status(401).json({
        success: false,
        message: 'Account is deactivated. Please contact support.'
      });
    }

    // Attach user to request object
    req.user = user;
    next();
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error during authentication',
      error: error.message
    });
  }
};

// @desc    Check if user is NOT authenticated (for login/register routes)
const requireGuest = (req, res, next) => {
  if (req.session && req.session.userId) {
    return res.status(400).json({
      success: false,
      message: 'You are already logged in'
    });
  }
  next();
};

// @desc    Check if user has specific role(s)
const requireRole = (...roles) => {
  return async (req, res, next) => {
    try {
      // First check authentication
      if (!req.session || !req.session.userId) {
        return res.status(401).json({
          success: false,
          message: 'Access denied. Please login first.'
        });
      }

      // Get user if not already attached
      let user = req.user;
      if (!user) {
        user = await User.findById(req.session.userId).select('-password');
        if (!user) {
          return res.status(401).json({
            success: false,
            message: 'User not found'
          });
        }
        req.user = user;
      }

      // Check if user has any of the required roles
      const hasRole = user.roles.some(role => roles.includes(role));
      
      if (!hasRole) {
        return res.status(403).json({
          success: false,
          message: `Access denied. Required role(s): ${roles.join(', ')}`
        });
      }

      next();
    } catch (error) {
      res.status(500).json({
        success: false,
        message: 'Server error during role verification',
        error: error.message
      });
    }
  };
};

// @desc    Check if user is admin
const requireAdmin = requireRole('admin');

// @desc    Check if user is moderator or admin
const requireModerator = requireRole('moderator', 'admin');

// @desc    Optional auth - attach user if authenticated but don't block if not
const optionalAuth = async (req, res, next) => {
  try {
    if (req.session && req.session.userId) {
      const user = await User.findById(req.session.userId).select('-password');
      if (user && user.isActive) {
        req.user = user;
      }
    }
    next();
  } catch (error) {
    // Don't block request on error in optional auth
    next();
  }
};

// @desc    Rate limiting middleware (simple in-memory implementation)
const createRateLimit = (maxRequests = 100, windowMs = 15 * 60 * 1000) => {
  const requests = new Map();

  return (req, res, next) => {
    const identifier = req.session?.userId || req.ip;
    const now = Date.now();
    const windowStart = now - windowMs;

    // Get or create request history for this identifier
    if (!requests.has(identifier)) {
      requests.set(identifier, []);
    }

    const userRequests = requests.get(identifier);

    // Remove old requests outside the window
    const recentRequests = userRequests.filter(time => time > windowStart);
    requests.set(identifier, recentRequests);

    // Check if limit exceeded
    if (recentRequests.length >= maxRequests) {
      return res.status(429).json({
        success: false,
        message: 'Too many requests. Please try again later.',
        retryAfter: Math.ceil((recentRequests[0] + windowMs - now) / 1000)
      });
    }

    // Add current request
    recentRequests.push(now);

    // Add rate limit headers
    res.setHeader('X-RateLimit-Limit', maxRequests);
    res.setHeader('X-RateLimit-Remaining', maxRequests - recentRequests.length);
    res.setHeader('X-RateLimit-Reset', new Date(now + windowMs));

    next();
  };
};

// @desc    Session timeout middleware
const checkSessionTimeout = (timeoutMs = 24 * 60 * 60 * 1000) => { // 24 hours default
  return (req, res, next) => {
    if (req.session && req.session.userId) {
      const now = Date.now();
      const lastActivity = req.session.lastActivity || req.session.cookie.originalMaxAge;

      if (now - lastActivity > timeoutMs) {
        req.session.destroy((err) => {
          if (err) {
            console.error('Session destruction error:', err);
          }
        });
        return res.status(401).json({
          success: false,
          message: 'Session expired. Please login again.'
        });
      }

      // Update last activity
      req.session.lastActivity = now;
    }
    next();
  };
};

// @desc    Validate session data
const validateSession = (req, res, next) => {
  if (req.session && req.session.userId) {
    // Basic session validation
    if (typeof req.session.userId !== 'string' || 
        req.session.userId.length !== 24) { // MongoDB ObjectId length
      req.session.destroy();
      return res.status(401).json({
        success: false,
        message: 'Invalid session data. Please login again.'
      });
    }
  }
  next();
};

// @desc    Log authentication events
const logAuthEvents = (req, res, next) => {
  const originalSend = res.send;
  
  res.send = function(body) {
    // Log authentication failures
    if (res.statusCode === 401 || res.statusCode === 403) {
      console.log(`Auth failure: ${req.method} ${req.path} - ${req.ip} - ${new Date().toISOString()}`);
    }
    
    // Log successful logins
    if (req.path.includes('login') && res.statusCode === 200) {
      console.log(`Login success: ${req.session?.userEmail} - ${req.ip} - ${new Date().toISOString()}`);
    }
    
    originalSend.call(this, body);
  };
  
  next();
};

// @desc    Security headers middleware
const securityHeaders = (req, res, next) => {
  // Prevent clickjacking
  res.setHeader('X-Frame-Options', 'DENY');
  
  // Prevent MIME type sniffing
  res.setHeader('X-Content-Type-Options', 'nosniff');
  
  // Enable XSS protection
  res.setHeader('X-XSS-Protection', '1; mode=block');
  
  // Referrer policy
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  
  // Content Security Policy (basic)
  res.setHeader('Content-Security-Policy', "default-src 'self'");
  
  next();
};

// @desc    CORS middleware for API
const corsMiddleware = (req, res, next) => {
  const allowedOrigins = process.env.ALLOWED_ORIGINS?.split(',') || ['http://localhost:3000'];
  const origin = req.headers.origin;

  if (allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Max-Age', '86400'); // 24 hours

  // Handle preflight requests
  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  next();
};

module.exports = {
  requireAuth,
  requireGuest,
  requireRole,
  requireAdmin,
  requireModerator,
  optionalAuth,
  createRateLimit,
  checkSessionTimeout,
  validateSession,
  logAuthEvents,
  securityHeaders,
  corsMiddleware
};