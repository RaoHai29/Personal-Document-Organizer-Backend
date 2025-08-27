const express = require('express');
let router = express.Router();
const {
  createCategory,
  getCategories,
  getCategory,
  updateCategory,
  deleteCategory,
  deleteCategoryAndMoveDocuments,
  getCategoryStats,
  getCategoryDocuments
} = require('../Controllers/categoryController');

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

// Validation middleware for category creation/update
const validateCategoryData = (req, res, next) => {
  const { name, color } = req.body;

  // Validate name
  if (req.method === 'POST' && !name) {
    return res.status(400).json({
      success: false,
      message: 'Category name is required'
    });
  }

  if (name && name.trim().length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Category name cannot be empty'
    });
  }

  if (name && name.length > 50) {
    return res.status(400).json({
      success: false,
      message: 'Category name cannot exceed 50 characters'
    });
  }

  // Validate color format if provided
  if (color && !/^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(color)) {
    return res.status(400).json({
      success: false,
      message: 'Invalid color format. Please use hex color format (e.g., #FF5733)'
    });
  }

  next();
};

// @route   POST /api/categories
// @desc    Create new category
// @access  Private
router.post('/', requireAuth, validateCategoryData, createCategory);

// @route   GET /api/categories
// @desc    Get all user categories
// @access  Private
router.get('/', requireAuth, getCategories);

// @route   GET /api/categories/stats
// @desc    Get category statistics
// @access  Private
router.get('/stats', requireAuth, getCategoryStats);

// @route   GET /api/categories/:id
// @desc    Get single category
// @access  Private
router.get('/:id', requireAuth, getCategory);

// @route   PUT /api/categories/:id
// @desc    Update category
// @access  Private
router.put('/:id', requireAuth, validateCategoryData, updateCategory);

// @route   DELETE /api/categories/:id
// @desc    Delete category (only if empty)
// @access  Private
router.delete('/:id', requireAuth, deleteCategory);

// @route   DELETE /api/categories/:id/move/:targetCategoryId
// @desc    Delete category and move documents to target category
// @access  Private
router.delete('/:id/move/:targetCategoryId', requireAuth, deleteCategoryAndMoveDocuments);

// @route   GET /api/categories/:id/documents
// @desc    Get all documents in a category
// @access  Private
router.get('/:id/documents', requireAuth, getCategoryDocuments);

// @route   POST /api/categories/:id/duplicate
// @desc    Duplicate a category (creates new category with same settings)
// @access  Private
router.post('/:id/duplicate', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const categoryId = req.params.id;

    const originalCategory = await require('../models/Category').findOne({
      _id: categoryId,
      user: userId
    });

    if (!originalCategory) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // Create duplicate category
    const duplicateCategory = new (require('../models/Category'))({
      name: `Copy of ${originalCategory.name}`,
      user: userId,
      description: originalCategory.description,
      color: originalCategory.color
    });

    await duplicateCategory.save();

    res.status(201).json({
      success: true,
      message: 'Category duplicated successfully',
      data: duplicateCategory
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'A category with this name already exists'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Server error duplicating category',
      error: error.message
    });
  }
});

// @route   PUT /api/categories/bulk-update
// @desc    Update multiple categories at once
// @access  Private
router.put('/bulk-update', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const { categories } = req.body;

    if (!Array.isArray(categories) || categories.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Categories array is required'
      });
    }

    const results = [];
    const errors = [];

    for (const categoryUpdate of categories) {
      try {
        const { id, ...updateData } = categoryUpdate;

        const category = await require('../models/Category').findOne({
          _id: id,
          user: userId
        });

        if (!category) {
          errors.push({ id, error: 'Category not found' });
          continue;
        }

        Object.assign(category, updateData);
        await category.save();
        results.push(category);
      } catch (error) {
        errors.push({ id: categoryUpdate.id, error: error.message });
      }
    }

    res.json({
      success: errors.length === 0,
      message: `Updated ${results.length} categories${errors.length > 0 ? ` with ${errors.length} errors` : ''}`,
      data: {
        updated: results,
        errors: errors
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error in bulk update',
      error: error.message
    });
  }
});

// @route   DELETE /api/categories/bulk-delete
// @desc    Delete multiple categories (only empty ones)
// @access  Private
router.delete('/bulk-delete', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const { categoryIds } = req.body;

    if (!Array.isArray(categoryIds) || categoryIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Category IDs array is required'
      });
    }

    const results = [];
    const errors = [];

    for (const categoryId of categoryIds) {
      try {
        const category = await require('../models/Category').findOne({
          _id: categoryId,
          user: userId
        });

        if (!category) {
          errors.push({ id: categoryId, error: 'Category not found' });
          continue;
        }

        // Check if category has documents
        const documentCount = await require('../models/Document').countDocuments({
          category: categoryId
        });

        if (documentCount > 0) {
          errors.push({ 
            id: categoryId, 
            name: category.name,
            error: `Category contains ${documentCount} document(s)` 
          });
          continue;
        }

        await require('../models/Category').findByIdAndDelete(categoryId);
        results.push({ id: categoryId, name: category.name });
      } catch (error) {
        errors.push({ id: categoryId, error: error.message });
      }
    }

    res.json({
      success: errors.length === 0,
      message: `Deleted ${results.length} categories${errors.length > 0 ? ` with ${errors.length} errors` : ''}`,
      data: {
        deleted: results,
        errors: errors
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error in bulk delete',
      error: error.message
    });
  }
});

// @route   GET /api/categories/search
// @desc    Search categories by name
// @access  Private
router.get('/search', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const { q, limit = 10 } = req.query;

    if (!q) {
      return res.status(400).json({
        success: false,
        message: 'Search query is required'
      });
    }

    const categories = await require('../models/Category').find({
      user: userId,
      name: { $regex: q, $options: 'i' }
    })
    .limit(parseInt(limit))
    .sort({ name: 1 });

    res.json({
      success: true,
      data: categories,
      count: categories.length
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error searching categories',
      error: error.message
    });
  }
});

// @route   PUT /api/categories/:id/archive
// @desc    Archive/Unarchive category (soft delete)
// @access  Private
router.put('/:id/archive', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const categoryId = req.params.id;
    const { archived = true } = req.body;

    const category = await require('../models/Category').findOne({
      _id: categoryId,
      user: userId
    });

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    category.archived = archived;
    await category.save();

    res.json({
      success: true,
      message: `Category ${archived ? 'archived' : 'unarchived'} successfully`,
      data: category
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error archiving category',
      error: error.message
    });
  }
});

module.exports = router;