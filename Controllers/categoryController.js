const Category = require('../models/Category');
const Document = require('../models/Document');

// @desc    Create new category
// @route   POST /api/categories
// @access  Private
const createCategory = async (req, res) => {
  try {
    const { name, description, color } = req.body;
    const userId = req.session.userId;

    // Validation
    if (!name) {
      return res.status(400).json({
        success: false,
        message: 'Category name is required'
      });
    }

    // Check if category already exists for this user
    const existingCategory = await Category.findOne({ name, user: userId });
    if (existingCategory) {
      return res.status(400).json({
        success: false,
        message: 'Category with this name already exists'
      });
    }

    // Create category
    const category = await Category.create({
      name,
      user: userId,
      description: description || '',
      color: color || '#007bff'
    });

    res.status(201).json({
      success: true,
      message: 'Category created successfully',
      data: category
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error creating category',
      error: error.message
    });
  }
};

// @desc    Get all user categories
// @route   GET /api/categories
// @access  Private
const getCategories = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { includeCount } = req.query;

    let categories;

    if (includeCount === 'true') {
      // Aggregate to include document count
      categories = await Category.aggregate([
        { $match: { user: userId } },
        {
          $lookup: {
            from: 'documents',
            localField: '_id',
            foreignField: 'category',
            as: 'documents'
          }
        },
        {
          $addFields: {
            documentCount: { $size: '$documents' }
          }
        },
        {
          $project: {
            documents: 0 // Remove the documents array from output
          }
        },
        { $sort: { createdAt: -1 } }
      ]);
    } else {
      categories = await Category.find({ user: userId }).sort({ createdAt: -1 });
    }

    res.status(200).json({
      success: true,
      data: categories,
      count: categories.length
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching categories',
      error: error.message
    });
  }
};

// @desc    Get single category
// @route   GET /api/categories/:id
// @access  Private
const getCategory = async (req, res) => {
  try {
    const userId = req.session.userId;
    const categoryId = req.params.id;

    const category = await Category.findOne({ _id: categoryId, user: userId });
    
    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // Get document count for this category
    const documentCount = await Document.countDocuments({ category: categoryId });

    res.status(200).json({
      success: true,
      data: {
        ...category.toObject(),
        documentCount
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching category',
      error: error.message
    });
  }
};

// @desc    Update category
// @route   PUT /api/categories/:id
// @access  Private
const updateCategory = async (req, res) => {
  try {
    const userId = req.session.userId;
    const categoryId = req.params.id;
    const { name, description, color } = req.body;

    const category = await Category.findOne({ _id: categoryId, user: userId });
    
    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // Check if new name conflicts with existing category
    if (name && name !== category.name) {
      const existingCategory = await Category.findOne({ 
        name, 
        user: userId, 
        _id: { $ne: categoryId } 
      });
      
      if (existingCategory) {
        return res.status(400).json({
          success: false,
          message: 'Category with this name already exists'
        });
      }
    }

    // Update fields
    category.name = name || category.name;
    category.description = description !== undefined ? description : category.description;
    category.color = color || category.color;

    await category.save();

    res.status(200).json({
      success: true,
      message: 'Category updated successfully',
      data: category
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error updating category',
      error: error.message
    });
  }
};

// @desc    Delete category
// @route   DELETE /api/categories/:id
// @access  Private
const deleteCategory = async (req, res) => {
  try {
    const userId = req.session.userId;
    const categoryId = req.params.id;

    const category = await Category.findOne({ _id: categoryId, user: userId });
    
    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // Check if category has documents
    const documentCount = await Document.countDocuments({ category: categoryId });
    
    if (documentCount > 0) {
      return res.status(400).json({
        success: false,
        message: `Cannot delete category. It contains ${documentCount} document(s). Please move or delete documents first.`
      });
    }

    // Delete category
    await Category.findByIdAndDelete(categoryId);

    res.status(200).json({
      success: true,
      message: 'Category deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error deleting category',
      error: error.message
    });
  }
};

// @desc    Delete category and move documents to another category
// @route   DELETE /api/categories/:id/move/:targetCategoryId
// @access  Private
const deleteCategoryAndMoveDocuments = async (req, res) => {
  try {
    const userId = req.session.userId;
    const categoryId = req.params.id;
    const targetCategoryId = req.params.targetCategoryId;

    // Verify both categories exist and belong to user
    const [category, targetCategory] = await Promise.all([
      Category.findOne({ _id: categoryId, user: userId }),
      Category.findOne({ _id: targetCategoryId, user: userId })
    ]);

    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    if (!targetCategory) {
      return res.status(404).json({
        success: false,
        message: 'Target category not found'
      });
    }

    // Move all documents to target category
    const updateResult = await Document.updateMany(
      { category: categoryId },
      { 
        category: targetCategoryId,
        $inc: { version: 1 }
      }
    );

    // Delete the category
    await Category.findByIdAndDelete(categoryId);

    res.status(200).json({
      success: true,
      message: `Category deleted successfully. ${updateResult.modifiedCount} document(s) moved to ${targetCategory.name}`,
      data: {
        deletedCategory: category.name,
        targetCategory: targetCategory.name,
        movedDocuments: updateResult.modifiedCount
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error deleting category and moving documents',
      error: error.message
    });
  }
};

// @desc    Get category statistics
// @route   GET /api/categories/stats
// @access  Private
const getCategoryStats = async (req, res) => {
  try {
    const userId = req.session.userId;

    const stats = await Category.aggregate([
      { $match: { user: userId } },
      {
        $lookup: {
          from: 'documents',
          localField: '_id',
          foreignField: 'category',
          as: 'documents'
        }
      },
      {
        $addFields: {
          documentCount: { $size: '$documents' },
          totalSize: { $sum: '$documents.fileSize' }
        }
      },
      {
        $project: {
          name: 1,
          color: 1,
          documentCount: 1,
          totalSize: 1,
          createdAt: 1
        }
      },
      { $sort: { documentCount: -1 } }
    ]);

    const totalCategories = stats.length;
    const totalDocuments = stats.reduce((sum, cat) => sum + cat.documentCount, 0);
    const totalSize = stats.reduce((sum, cat) => sum + cat.totalSize, 0);

    res.status(200).json({
      success: true,
      data: {
        categories: stats,
        summary: {
          totalCategories,
          totalDocuments,
          totalSize,
          averageDocsPerCategory: totalCategories > 0 ? Math.round(totalDocuments / totalCategories) : 0
        }
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching category statistics',
      error: error.message
    });
  }
};

// @desc    Get documents in a category
// @route   GET /api/categories/:id/documents
// @access  Private
const getCategoryDocuments = async (req, res) => {
  try {
    const userId = req.session.userId;
    const categoryId = req.params.id;
    const { page = 1, limit = 10 } = req.query;

    // Verify category exists and belongs to user
    const category = await Category.findOne({ _id: categoryId, user: userId });
    if (!category) {
      return res.status(404).json({
        success: false,
        message: 'Category not found'
      });
    }

    // Pagination
    const skip = (page - 1) * limit;

    const documents = await Document.find({ category: categoryId, user: userId })
      .populate('category', 'name color')
      .sort({ createdAt: -1 })
      .limit(limit * 1)
      .skip(skip);

    const total = await Document.countDocuments({ category: categoryId, user: userId });

    res.status(200).json({
      success: true,
      data: {
        category: category,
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
      message: 'Server error fetching category documents',
      error: error.message
    });
  }
};

module.exports = {
  createCategory,
  getCategories,
  getCategory,
  updateCategory,
  deleteCategory,
  deleteCategoryAndMoveDocuments,
  getCategoryStats,
  getCategoryDocuments
};