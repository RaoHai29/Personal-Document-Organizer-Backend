const Document = require('../models/Document');
const Category = require('../models/Category');
const path = require('path');
const fs = require('fs').promises;

// @desc    Upload new document
// @route   POST /api/documents/upload
// @access  Private
const uploadDocument = async (req, res) => {
  try {
    const { title, categoryId, description, tags } = req.body;
    const userId = req.session.userId;

    // Validation
    if (!title || !categoryId || !req.file) {
      return res.status(400).json({
        success: false,
        message: 'Please provide title, category, and file'
      });
    }

    // Verify category exists and belongs to user
    const category = await Category.findOne({ _id: categoryId, user: userId });
    if (!category) {
      return res.status(400).json({
        success: false,
        message: 'Invalid category'
      });
    }

    // Create document
    const document = await Document.create({
      title,
      category: categoryId,
      user: userId,
      fileURL: req.file.path,
      fileName: req.file.filename,
      fileSize: req.file.size,
      mimeType: req.file.mimetype,
      description: description || '',
      tags: tags ? tags.split(',').map(tag => tag.trim()) : []
    });

    await document.populate(['category', 'user'], 'name');

    res.status(201).json({
      success: true,
      message: 'Document uploaded successfully',
      data: document
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error during document upload',
      error: error.message
    });
  }
};

// @desc    Get all user documents
// @route   GET /api/documents
// @access  Private
const getDocuments = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { category, search, page = 1, limit = 10 } = req.query;

    // Build query
    let query = { user: userId };
    
    if (category) {
      query.category = category;
    }

    if (search) {
      query.$text = { $search: search };
    }

    // Pagination
    const skip = (page - 1) * limit;
    
    const documents = await Document.find(query)
      .populate('category', 'name color')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip(skip);

    const total = await Document.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        documents,
        pagination: {
          current: page,
          total: Math.ceil(total / limit),
          count: documents.length,
          totalDocuments: total
        }
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching documents',
      error: error.message
    });
  }
};

// @desc    Get single document
// @route   GET /api/documents/:id
// @access  Private
const getDocument = async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;

    const document = await Document.findOne({ _id: documentId, user: userId })
      .populate('category', 'name color')
      .populate('user', 'name email');

    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    res.status(200).json({
      success: true,
      data: document
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching document',
      error: error.message
    });
  }
};

// @desc    Update document
// @route   PUT /api/documents/:id
// @access  Private
const updateDocument = async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;
    const { title, categoryId, description, tags } = req.body;

    const document = await Document.findOne({ _id: documentId, user: userId });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    // Verify category if provided
    if (categoryId) {
      const category = await Category.findOne({ _id: categoryId, user: userId });
      if (!category) {
        return res.status(400).json({
          success: false,
          message: 'Invalid category'
        });
      }
      document.category = categoryId;
    }

    // Update fields
    document.title = title || document.title;
    document.description = description !== undefined ? description : document.description;
    document.tags = tags ? tags.split(',').map(tag => tag.trim()) : document.tags;
    document.version += 1;

    await document.save();
    await document.populate('category', 'name color');

    res.status(200).json({
      success: true,
      message: 'Document updated successfully',
      data: document
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error updating document',
      error: error.message
    });
  }
};

// @desc    Delete document
// @route   DELETE /api/documents/:id
// @access  Private
const deleteDocument = async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;

    const document = await Document.findOne({ _id: documentId, user: userId });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    // Delete file from filesystem
    try {
      await fs.unlink(document.fileURL);
    } catch (fileError) {
      console.error('Error deleting file:', fileError);
    }

    // Delete document from database
    await Document.findByIdAndDelete(documentId);

    res.status(200).json({
      success: true,
      message: 'Document deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error deleting document',
      error: error.message
    });
  }
};

// @desc    Preview document (serve file)
// @route   GET /api/documents/:id/preview
// @access  Private
const previewDocument = async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;

    const document = await Document.findOne({ _id: documentId, user: userId });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    // Check if file exists
    try {
      await fs.access(document.fileURL);
    } catch (error) {
      return res.status(404).json({
        success: false,
        message: 'File not found on server'
      });
    }

    // Set appropriate headers
    res.setHeader('Content-Type', document.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="${document.fileName}"`);
    
    // Send file
    res.sendFile(path.resolve(document.fileURL));
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error previewing document',
      error: error.message
    });
  }
};

// @desc    Download document
// @route   GET /api/documents/:id/download
// @access  Private
const downloadDocument = async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;

    const document = await Document.findOne({ _id: documentId, user: userId });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    // Check if file exists
    try {
      await fs.access(document.fileURL);
    } catch (error) {
      return res.status(404).json({
        success: false,
        message: 'File not found on server'
      });
    }

    // Set download headers
    res.setHeader('Content-Type', document.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${document.fileName}"`);
    
    // Send file
    res.download(document.fileURL, document.fileName);
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error downloading document',
      error: error.message
    });
  }
};

// @desc    Update document OCR text
// @route   PUT /api/documents/:id/ocr
// @access  Private
const updateOCRText = async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;
    const { ocrText } = req.body;

    const document = await Document.findOne({ _id: documentId, user: userId });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    document.ocrText = ocrText || '';
    await document.save();

    res.status(200).json({
      success: true,
      message: 'OCR text updated successfully',
      data: { ocrText: document.ocrText }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error updating OCR text',
      error: error.message
    });
  }
};

// @desc    Categorize document (move to different category)
// @route   PUT /api/documents/:id/categorize
// @access  Private
const categorizeDocument = async (req, res) => {
  try {
    const userId = req.session.userId;
    const documentId = req.params.id;
    const { categoryId } = req.body;

    if (!categoryId) {
      return res.status(400).json({
        success: false,
        message: 'Please provide category ID'
      });
    }

    // Verify category exists and belongs to user
    const category = await Category.findOne({ _id: categoryId, user: userId });
    if (!category) {
      return res.status(400).json({
        success: false,
        message: 'Invalid category'
      });
    }

    // Find and update document
    const document = await Document.findOne({ _id: documentId, user: userId });
    if (!document) {
      return res.status(404).json({
        success: false,
        message: 'Document not found'
      });
    }

    document.category = categoryId;
    document.version += 1;
    await document.save();
    await document.populate('category', 'name color');

    res.status(200).json({
      success: true,
      message: 'Document categorized successfully',
      data: document
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error categorizing document',
      error: error.message
    });
  }
};

module.exports = {
  uploadDocument,
  getDocuments,
  getDocument,
  updateDocument,
  deleteDocument,
  previewDocument,
  downloadDocument,
  updateOCRText,
  categorizeDocument
};