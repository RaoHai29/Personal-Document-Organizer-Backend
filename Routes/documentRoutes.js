const express = require('express');
let router = express.Router();
const multer = require('multer');
let path = require('path');
const {
  uploadDocument,
  getDocuments,
  getDocument,
  updateDocument,
  deleteDocument,
  previewDocument,
  downloadDocument,
  updateOCRText,
  categorizeDocument
} = require('../Controllers/documentController');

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

// Configure multer for file uploads
let storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, 'uploads/documents/');
  },
  filename: function (req, file, cb) {
    // Generate unique filename with timestamp and random number
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const extension = path.extname(file.originalname);
    const baseName = path.basename(file.originalname, extension);
    cb(null, `${baseName}-${uniqueSuffix}${extension}`);
  }
});

// File filter to restrict file types
const fileFilter = (req, file, cb) => {
  // Allowed file types
  let allowedTypes = [
    'application/pdf',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/plain',
    'text/csv'
  ];

  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error(`File type ${file.mimetype} is not allowed`), false);
  }
};

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 10 * 1024 * 1024 // 10MB limit
  },
  fileFilter: fileFilter
});

// Error handling middleware for multer
const handleMulterError = (error, req, res, next) => {
  if (error instanceof multer.MulterError) {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({
        success: false,
        message: 'File size too large. Maximum size is 10MB.'
      });
    }
    return res.status(400).json({
      success: false,
      message: 'File upload error: ' + error.message
    });
  }
  
  if (error.message.includes('File type')) {
    return res.status(400).json({
      success: false,
      message: error.message
    });
  }
  
  next(error);
};

// @route   POST /api/documents/upload
// @desc    Upload new document
// @access  Private
router.post('/upload', requireAuth, upload.single('document'), handleMulterError, uploadDocument);

// @route   GET /api/documents
// @desc    Get all user documents with filtering and pagination
// @access  Private
router.get('/', requireAuth, getDocuments);

// @route   GET /api/documents/:id
// @desc    Get single document
// @access  Private
router.get('/:id', requireAuth, getDocument);

// @route   PUT /api/documents/:id
// @desc    Update document metadata
// @access  Private
router.put('/:id', requireAuth, updateDocument);

// @route   DELETE /api/documents/:id
// @desc    Delete document
// @access  Private
router.delete('/:id', requireAuth, deleteDocument);

// @route   GET /api/documents/:id/preview
// @desc    Preview document (serve file for viewing)
// @access  Private
router.get('/:id/preview', requireAuth, previewDocument);

// @route   GET /api/documents/:id/download
// @desc    Download document
// @access  Private
router.get('/:id/download', requireAuth, downloadDocument);

// @route   PUT /api/documents/:id/ocr
// @desc    Update document OCR text
// @access  Private
router.put('/:id/ocr', requireAuth, updateOCRText);

// @route   PUT /api/documents/:id/categorize
// @desc    Move document to different category
// @access  Private
router.put('/:id/categorize', requireAuth, categorizeDocument);

// @route   POST /api/documents/:id/duplicate
// @desc    Create a duplicate of document
// @access  Private
router.post('/:id/duplicate', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;

    const originalDoc = await require('../models/Document').findOne({ 
      _id: documentId, 
      user: userId 
    });

    if (!originalDoc) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    // Create duplicate (you might want to copy the file as well)
    const duplicateDoc = new (require('../models/Document'))({
      title: `Copy of ${originalDoc.title}`,
      category: originalDoc.category,
      user: userId,
      fileURL: originalDoc.fileURL, // You might want to copy the actual file
      fileName: `copy-${originalDoc.fileName}`,
      fileSize: originalDoc.fileSize,
      mimeType: originalDoc.mimeType,
      ocrText: originalDoc.ocrText,
      description: originalDoc.description,
      tags: [...originalDoc.tags],
      version: 1
    });

    await duplicateDoc.save();
    await duplicateDoc.populate('category', 'name color');

    res.status(201).json({
      success: true,
      message: 'Document duplicated successfully',
      data: duplicateDoc
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error duplicating document',
      error: error.message
    });
  }
});

// @route   GET /api/documents/search/advanced
// @desc    Advanced search with multiple parameters
// @access  Private
router.get('/search/advanced', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const {
      query,
      category,
      tags,
      dateFrom,
      dateTo,
      fileType,
      minSize,
      maxSize,
      page = 1,
      limit = 10
    } = req.query;

    // Build search criteria
    let searchCriteria = { user: userId };

    // Text search
    if (query) {
      searchCriteria.$text = { $search: query };
    }

    // Category filter
    if (category) {
      searchCriteria.category = category;
    }

    // Tags filter
    if (tags) {
      const tagArray = tags.split(',').map(tag => tag.trim());
      searchCriteria.tags = { $in: tagArray };
    }

    // Date range filter
    if (dateFrom || dateTo) {
      searchCriteria.createdAt = {};
      if (dateFrom) searchCriteria.createdAt.$gte = new Date(dateFrom);
      if (dateTo) searchCriteria.createdAt.$lte = new Date(dateTo);
    }

    // File type filter
    if (fileType) {
      searchCriteria.mimeType = { $regex: fileType, $options: 'i' };
    }

    // File size filter
    if (minSize || maxSize) {
      searchCriteria.fileSize = {};
      if (minSize) searchCriteria.fileSize.$gte = parseInt(minSize);
      if (maxSize) searchCriteria.fileSize.$lte = parseInt(maxSize);
    }

    // Pagination
    const skip = (page - 1) * limit;

    const documents = await require('../models/Document').find(searchCriteria)
      .populate('category', 'name color')
      .sort({ score: { $meta: 'textScore' }, createdAt: -1 })
      .limit(limit * 1)
      .skip(skip);

    const total = await require('../models/Document').countDocuments(searchCriteria);

    res.json({
      success: true,
      data: {
        documents,
        pagination: {
          current: page,
          total: Math.ceil(total / limit),
          count: documents.length,
          totalDocuments: total
        },
        searchCriteria: req.query
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error in advanced search',
      error: error.message
    });
  }
});

// @route   GET /api/documents/stats/overview
// @desc    Get document statistics overview
// @access  Private
router.get('/stats/overview', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const Document = require('../models/Document');

    const stats = await Document.aggregate([
      { $match: { user: userId } },
      {
        $facet: {
          totalStats: [
            {
              $group: {
                _id: null,
                totalDocuments: { $sum: 1 },
                totalSize: { $sum: '$fileSize' },
                avgSize: { $avg: '$fileSize' }
              }
            }
          ],
          byCategory: [
            {
              $group: {
                _id: '$category',
                count: { $sum: 1 },
                totalSize: { $sum: '$fileSize' }
              }
            },
            {
              $lookup: {
                from: 'categories',
                localField: '_id',
                foreignField: '_id',
                as: 'categoryInfo'
              }
            }
          ],
          byFileType: [
            {
              $group: {
                _id: '$mimeType',
                count: { $sum: 1 },
                totalSize: { $sum: '$fileSize' }
              }
            }
          ],
          recentActivity: [
            { $sort: { createdAt: -1 } },
            { $limit: 5 },
            {
              $project: {
                title: 1,
                createdAt: 1,
                fileSize: 1
              }
            }
          ]
        }
      }
    ]);

    res.json({
      success: true,
      data: stats[0]
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching document statistics',
      error: error.message
    });
  }
});

module.exports = router;