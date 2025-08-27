const multer = require('multer');
const path = require('path');
const fs = require('fs').promises;
const AWS = require('aws-sdk');
const { AppError } = require('./errorMiddleware');

// Configure AWS S3 (if using S3)
const s3 = new AWS.S3({
  accessKeyId: process.env.AWS_ACCESS_KEY_ID,
  secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  region: process.env.AWS_REGION || 'us-east-1'
});

const BUCKET_NAME = process.env.AWS_BUCKET_NAME;

// Allowed file types and their MIME types
const ALLOWED_FILE_TYPES = {
  // Documents
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.ms-powerpoint': 'ppt',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'pptx',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/rtf': 'rtf',
  
  // Images
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/bmp': 'bmp',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  
  // Archives
  'application/zip': 'zip',
  'application/x-rar-compressed': 'rar',
  'application/x-7z-compressed': '7z'
};

// File size limits (in bytes)
const FILE_SIZE_LIMITS = {
  document: 10 * 1024 * 1024,    // 10MB for documents
  image: 5 * 1024 * 1024,        // 5MB for images
  archive: 50 * 1024 * 1024,     // 50MB for archives
  default: 10 * 1024 * 1024      // 10MB default
};

// @desc    Create upload directories if they don't exist
const ensureUploadDirs = async () => {
  const dirs = [
    'uploads',
    'uploads/documents',
    'uploads/images',
    'uploads/temp'
  ];

  for (const dir of dirs) {
    try {
      await fs.access(dir);
    } catch {
      await fs.mkdir(dir, { recursive: true });
    }
  }
};

// @desc    Generate unique filename
const generateFileName = (originalName, userId) => {
  const timestamp = Date.now();
  const random = Math.round(Math.random() * 1E9);
  const extension = path.extname(originalName).toLowerCase();
  const baseName = path.basename(originalName, extension)
    .replace(/[^a-zA-Z0-9]/g, '_')
    .substring(0, 50);
  
  return `${userId}_${baseName}_${timestamp}_${random}${extension}`;
};

// @desc    Local storage configuration
const localStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    let uploadPath = 'uploads/documents/';
    
    if (file.mimetype.startsWith('image/')) {
      uploadPath = 'uploads/images/';
    }
    
    cb(null, uploadPath);
  },
  filename: function (req, file, cb) {
    const userId = req.session?.userId || 'anonymous';
    const fileName = generateFileName(file.originalname, userId);
    cb(null, fileName);
  }
});

// @desc    S3 storage configuration
const s3Storage = multer.memoryStorage(); // Store in memory for S3 upload

// @desc    File filter function
const fileFilter = (req, file, cb) => {
  // Check file type
  if (!ALLOWED_FILE_TYPES[file.mimetype]) {
    return cb(new AppError(
      `File type '${file.mimetype}' is not allowed. Allowed types: ${Object.keys(ALLOWED_FILE_TYPES).join(', ')}`,
      400
    ), false);
  }

  // Additional security checks
  const fileExtension = path.extname(file.originalname).toLowerCase();
  const expectedExtension = '.' + ALLOWED_FILE_TYPES[file.mimetype];
  
  if (fileExtension !== expectedExtension && file.mimetype !== 'image/jpeg') {
    return cb(new AppError(
      `File extension '${fileExtension}' does not match MIME type '${file.mimetype}'`,
      400
    ), false);
  }

  cb(null, true);
};

// @desc    Get file size limit based on file type
const getFileSizeLimit = (mimetype) => {
  if (mimetype.startsWith('image/')) {
    return FILE_SIZE_LIMITS.image;
  }
  if (mimetype.includes('zip') || mimetype.includes('rar') || mimetype.includes('7z')) {
    return FILE_SIZE_LIMITS.archive;
  }
  return FILE_SIZE_LIMITS.document;
};

// @desc    Create multer instance for local storage
const createLocalUpload = (options = {}) => {
  const {
    maxFileSize = FILE_SIZE_LIMITS.default,
    maxFiles = 1,
    allowedTypes = Object.keys(ALLOWED_FILE_TYPES)
  } = options;

  return multer({
    storage: localStorage,
    limits: {
      fileSize: maxFileSize,
      files: maxFiles
    },
    fileFilter: (req, file, cb) => {
      // Custom type checking if specified
      if (allowedTypes && !allowedTypes.includes(file.mimetype)) {
        return cb(new AppError(
          `File type '${file.mimetype}' is not allowed for this upload`,
          400
        ), false);
      }
      
      fileFilter(req, file, cb);
    }
  });
};

// @desc    Upload file to S3
const uploadToS3 = async (file, folder = 'documents') => {
  if (!BUCKET_NAME) {
    throw new AppError('S3 bucket not configured', 500);
  }

  const fileName = generateFileName(file.originalname, Date.now().toString());
  const key = `${folder}/${fileName}`;

  const params = {
    Bucket: BUCKET_NAME,
    Key: key,
    Body: file.buffer,
    ContentType: file.mimetype,
    ACL: 'private', // or 'public-read' if needed
    Metadata: {
      originalName: file.originalname,
      uploadDate: new Date().toISOString()
    }
  };

  try {
    const result = await s3.upload(params).promise();
    return {
      url: result.Location,
      key: result.Key,
      bucket: result.Bucket,
      etag: result.ETag
    };
  } catch (error) {
    throw new AppError(`S3 upload failed: ${error.message}`, 500);
  }
};

// @desc    Delete file from S3
const deleteFromS3 = async (key) => {
  if (!BUCKET_NAME) {
    throw new AppError('S3 bucket not configured', 500);
  }

  const params = {
    Bucket: BUCKET_NAME,
    Key: key
  };

  try {
    await s3.deleteObject(params).promise();
    return true;
  } catch (error) {
    console.error('S3 deletion error:', error);
    return false;
  }
};

// @desc    S3 upload middleware
const s3UploadMiddleware = (options = {}) => {
  const upload = multer({
    storage: s3Storage,
    limits: {
      fileSize: options.maxFileSize || FILE_SIZE_LIMITS.default,
      files: options.maxFiles || 1
    },
    fileFilter
  });

  return async (req, res, next) => {
    upload.single('document')(req, res, async (err) => {
      if (err) {
        return next(err);
      }

      if (!req.file) {
        return next(new AppError('No file uploaded', 400));
      }

      try {
        const s3Result = await uploadToS3(req.file, options.folder);
        req.file.s3 = s3Result;
        req.file.location = s3Result.url;
        next();
      } catch (error) {
        next(error);
      }
    });
  };
};

// @desc    Validate uploaded file
const validateUploadedFile = (req, res, next) => {
  if (!req.file) {
    return next(new AppError('No file uploaded', 400));
  }

  const file = req.file;
  
  // Additional validation
  if (file.size === 0) {
    return next(new AppError('Uploaded file is empty', 400));
  }

  // Virus scan placeholder (you can integrate with antivirus service)
  if (file.originalname.includes('virus') || file.originalname.includes('malware')) {
    return next(new AppError('File failed security scan', 400));
  }

  // File name validation
  if (file.originalname.length > 255) {
    return next(new AppError('File name is too long (max 255 characters)', 400));
  }

  // Check for dangerous file extensions
  const dangerousExtensions = ['.exe', '.bat', '.cmd', '.scr', '.pif', '.vbs', '.js'];
  const fileExtension = path.extname(file.originalname).toLowerCase();
  
  if (dangerousExtensions.includes(fileExtension)) {
    return next(new AppError(`File type '${fileExtension}' is not allowed for security reasons`, 400));
  }

  next();
};

// @desc    Handle upload errors
// @desc    Handle upload errors
const handleUploadError = (error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    // Multer-specific errors
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: `File size exceeds the limit of ${error.limit} bytes` });
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ message: `Too many files uploaded. Maximum allowed is ${error.limit}` });
    }
    return res.status(400).json({ message: error.message });
  } else if (error instanceof AppError) {
    // Custom application errors
    return res.status(error.statusCode || 500).json({ message: error.message });
  } else {
    // Unknown errors
    console.error('Upload error:', error);
    return res.status(500).json({ message: 'An unexpected error occurred during file upload' });
  }
};

// Export functions and middlewares
module.exports = {
  ensureUploadDirs,
  createLocalUpload,
  s3UploadMiddleware,
  validateUploadedFile,
  handleUploadError,
  uploadToS3,
  deleteFromS3,
  ALLOWED_FILE_TYPES,
  FILE_SIZE_LIMITS
};