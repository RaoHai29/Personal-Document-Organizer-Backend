const fs = require('fs');
const path = require('path');

// Custom Error Class
class AppError extends Error {
  constructor(message, statusCode, isOperational = true) {
    super(message);
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    this.status = `${statusCode}`.startsWith('4') ? 'fail' : 'error';

    Error.captureStackTrace(this, this.constructor);
  }
}

// @desc    Log errors to file
const logError = (error, req = null) => {
  const logDir = 'logs';
  const logFile = path.join(logDir, 'error.log');

  // Create logs directory if it doesn't exist
  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  const timestamp = new Date().toISOString();
  const userInfo = req?.session?.userId ? `User: ${req.session.userId}` : 'User: Anonymous';
  const requestInfo = req ? `${req.method} ${req.path}` : 'No request info';
  
  const errorLog = {
    timestamp,
    level: 'ERROR',
    message: error.message,
    stack: error.stack,
    statusCode: error.statusCode || 500,
    userInfo,
    requestInfo,
    userAgent: req?.get('User-Agent') || 'Unknown',
    ip: req?.ip || 'Unknown'
  };

  const logEntry = JSON.stringify(errorLog) + '\n';

  fs.appendFileSync(logFile, logEntry);
};

// @desc    Handle Mongoose validation errors
const handleValidationError = (error) => {
  const errors = Object.values(error.errors).map(val => val.message);
  const message = `Validation Error: ${errors.join('. ')}`;
  return new AppError(message, 400);
};

// @desc    Handle Mongoose duplicate key errors
const handleDuplicateKeyError = (error) => {
  const field = Object.keys(error.keyValue)[0];
  const value = error.keyValue[field];
  const message = `Duplicate value '${value}' for field '${field}'. Please use another value.`;
  return new AppError(message, 400);
};

// @desc    Handle Mongoose cast errors
const handleCastError = (error) => {
  const message = `Invalid ${error.path}: ${error.value}`;
  return new AppError(message, 400);
};

// @desc    Handle JWT errors (for future JWT implementation)
const handleJWTError = () => {
  return new AppError('Invalid token. Please login again.', 401);
};

// @desc    Handle JWT expired errors
const handleJWTExpiredError = () => {
  return new AppError('Your token has expired. Please login again.', 401);
};

// @desc    Handle multer errors
const handleMulterError = (error) => {
  if (error.code === 'LIMIT_FILE_SIZE') {
    return new AppError('File size too large', 400);
  }
  if (error.code === 'LIMIT_FILE_COUNT') {
    return new AppError('Too many files uploaded', 400);
  }
  if (error.code === 'LIMIT_UNEXPECTED_FILE') {
    return new AppError('Unexpected file field', 400);
  }
  return new AppError(error.message, 400);
};

// @desc    Send error response for development
const sendErrorDev = (err, req, res) => {
  // Log error for development
  console.error('ERROR DETAILS:', {
    error: err,
    stack: err.stack,
    request: {
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: req.body,
      params: req.params,
      query: req.query
    }
  });

  res.status(err.statusCode || 500).json({
    success: false,
    error: {
      message: err.message,
      statusCode: err.statusCode,
      status: err.status,
      stack: err.stack,
      details: err
    }
  });
};

// @desc    Send error response for production
const sendErrorProd = (err, req, res) => {
  // Operational errors: send message to client
  if (err.isOperational) {
    res.status(err.statusCode).json({
      success: false,
      message: err.message
    });
  } else {
    // Programming or other unknown errors: don't leak error details
    console.error('ERROR:', err);
    
    res.status(500).json({
      success: false,
      message: 'Something went wrong on our end. Please try again later.'
    });
  }
};

// @desc    Main error handling middleware
const errorHandler = (err, req, res, next) => {
  let error = { ...err };
  error.message = err.message;

  // Log error
  logError(error, req);

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    error = handleValidationError(err);
  }

  // Mongoose duplicate key error
  if (err.code === 11000) {
    error = handleDuplicateKeyError(err);
  }

  // Mongoose cast error
  if (err.name === 'CastError') {
    error = handleCastError(err);
  }

  // JWT errors (for future use)
  if (err.name === 'JsonWebTokenError') {
    error = handleJWTError();
  }

  if (err.name === 'TokenExpiredError') {
    error = handleJWTExpiredError();
  }

  // Multer errors
  if (err.name === 'MulterError') {
    error = handleMulterError(err);
  }

  // File system errors
  if (err.code === 'ENOENT') {
    error = new AppError('File not found', 404);
  }

  if (err.code === 'EACCES') {
    error = new AppError('Permission denied', 403);
  }

  // Send error response
  if (process.env.NODE_ENV === 'development') {
    sendErrorDev(error, req, res);
  } else {
    sendErrorProd(error, req, res);
  }
};

// @desc    Handle 404 errors (route not found)
const notFound = (req, res, next) => {
  const message = `Route ${req.originalUrl} not found`;
  res.status(404).json({
    success: false,
    message
  });
};

// @desc    Async error handler wrapper
const asyncHandler = (fn) => (req, res, next) => {
  Promise.resolve(fn(req, res, next)).catch(next);
};

// @desc    Validation error handler
const validationErrorHandler = (schema) => {
  return (req, res, next) => {
    const { error } = schema.validate(req.body);
    
    if (error) {
      const message = error.details.map(detail => detail.message).join(', ');
      return next(new AppError(message, 400));
    }
    
    next();
  };
};

// @desc    Rate limit error handler
const rateLimitErrorHandler = (err, req, res, next) => {
  if (err.status === 429) {
    return res.status(429).json({
      success: false,
      message: 'Too many requests. Please try again later.',
      retryAfter: err.retryAfter || 60
    });
  }
  next(err);
};

// @desc    Database connection error handler
const dbErrorHandler = (err, req, res, next) => {
  if (err.name === 'MongooseError' || err.name === 'MongoError') {
    console.error('Database Error:', err);
    return res.status(503).json({
      success: false,
      message: 'Database service temporarily unavailable. Please try again later.'
    });
  }
  next(err);
};

// @desc    File operation error handler
const fileErrorHandler = (err, req, res, next) => {
  if (err.syscall === 'open' || err.syscall === 'stat') {
    return res.status(404).json({
      success: false,
      message: 'Requested file not found'
    });
  }

  if (err.syscall === 'unlink') {
    console.error('File deletion error:', err);
    // Don't fail the request if file deletion fails
    return res.status(200).json({
      success: true,
      message: 'Operation completed (with file cleanup warning)'
    });
  }

  next(err);
};

// @desc    Memory usage monitor (for development)
const memoryMonitor = (req, res, next) => {
  if (process.env.NODE_ENV === 'development') {
    const used = process.memoryUsage();
    const warnings = [];

    Object.keys(used).forEach(key => {
      const mb = Math.round(((used[key] / 1024 / 1024) * 100)) / 100;
      if (mb > 100) { // Warn if over 100MB
        warnings.push(`${key}: ${mb} MB`);
      }
    });

    if (warnings.length > 0) {
      console.warn(`High memory usage detected: ${warnings.join(', ')}`);
    }
  }
  next();
};

// @desc    Request timeout handler
const timeoutHandler = (timeoutMs = 30000) => {
  return (req, res, next) => {
    res.timeout = setTimeout(() => {
      if (!res.headersSent) {
        res.status(408).json({
          success: false,
          message: 'Request timeout. The server took too long to respond.'
        });
      }
    }, timeoutMs);

    // Clear timeout on response
    res.on('finish', () => {
      clearTimeout(res.timeout);
    });

    next();
  };
};

// @desc    Health check endpoint
const healthCheck = (req, res) => {
  const healthInfo = {
    status: 'OK',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    environment: process.env.NODE_ENV || 'development'
  };

  res.status(200).json({
    success: true,
    data: healthInfo
  });
};

module.exports = {
  AppError,
  errorHandler,
  notFound,
  asyncHandler,
  validationErrorHandler,
  rateLimitErrorHandler,
  dbErrorHandler,
  fileErrorHandler,
  memoryMonitor,
  timeoutHandler,
  healthCheck,
  logError
};