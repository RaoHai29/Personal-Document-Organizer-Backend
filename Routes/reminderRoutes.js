const express = require('express');
let router = express.Router();
const {
  createReminder,
  getReminders,
  getReminder,
  updateReminder,
  deleteReminder,
  completeReminder,
  sendNotification,
  getReminderStats,
  checkDueReminders
} = require('../Controllers/reminderController');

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

// Validation middleware for reminder creation/update
const validateReminderData = (req, res, next) => {
  const { documentId, dueDate, title, priority } = req.body;

  // Validate required fields for POST requests
  if (req.method === 'POST') {
    if (!documentId) {
      return res.status(400).json({
        success: false,
        message: 'Document ID is required'
      });
    }

    if (!dueDate) {
      return res.status(400).json({
        success: false,
        message: 'Due date is required'
      });
    }

    if (!title) {
      return res.status(400).json({
        success: false,
        message: 'Reminder title is required'
      });
    }
  }

  // Validate due date format and future date
  if (dueDate) {
    const parsedDate = new Date(dueDate);
    
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        message: 'Invalid due date format'
      });
    }

    if (parsedDate <= new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Due date must be in the future'
      });
    }
  }

  // Validate title length
  if (title && (title.trim().length === 0 || title.length > 100)) {
    return res.status(400).json({
      success: false,
      message: 'Title must be between 1 and 100 characters'
    });
  }

  // Validate priority
  if (priority && !['low', 'medium', 'high'].includes(priority)) {
    return res.status(400).json({
      success: false,
      message: 'Priority must be low, medium, or high'
    });
  }

  next();
};

// @route   POST /api/reminders
// @desc    Create new reminder
// @access  Private
router.post('/', requireAuth, validateReminderData, createReminder);

// @route   GET /api/reminders
// @desc    Get all user reminders with filtering and pagination
// @access  Private
router.get('/', requireAuth, getReminders);

// @route   GET /api/reminders/stats
// @desc    Get reminder statistics
// @access  Private
router.get('/stats', requireAuth, getReminderStats);

// @route   POST /api/reminders/check-due
// @desc    Check and send due reminders (for cron job)
// @access  Private
router.post('/check-due', checkDueReminders);

// @route   GET /api/reminders/upcoming
// @desc    Get upcoming reminders (next 7 days)
// @access  Private
router.get('/upcoming', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    const { days = 7 } = req.query;
    
    const futureDate = new Date();
    futureDate.setDate(futureDate.getDate() + parseInt(days));

    const reminders = await require('../models/Reminder').find({
      user: userId,
      isActive: true,
      dueDate: {
        $gte: new Date(),
        $lte: futureDate
      }
    })
    .populate('document', 'title fileName category')
    .populate({
      path: 'document',
      populate: {
        path: 'category',
        select: 'name color'
      }
    })
    .sort({ dueDate: 1 });

    res.json({
      success: true,
      data: reminders,
      count: reminders.length,
      period: `Next ${days} days`
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching upcoming reminders',
      error: error.message
    });
  }
});

// @route   GET /api/reminders/overdue
// @desc    Get overdue reminders
// @access  Private
router.get('/overdue', requireAuth, async (req, res) => {
  try {
    const userId = req.session.userId;
    
    const reminders = await require('../models/Reminder').find({
      user: userId,
      isActive: true,
      dueDate: { $lt: new Date() }
    })
    .populate('document', 'title fileName category')
    .populate({
      path: 'document',
      populate: {
        path: 'category',
        select: 'name color'
      }
    })
    .sort({ dueDate: 1 });

    res.json({
      success: true,
      data: reminders,
      count: reminders.length
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching overdue reminders',
      error: error.message
    });
  }
});

// @route   GET /api/reminders/:id
// @desc    Get single reminder
// @access  Private
router.get('/:id', requireAuth, getReminder);

// @route   PUT /api/reminders/:id
// @desc    Update reminder
// @access  Private
router.put('/:id', requireAuth, validateReminderData, updateReminder);

// @route   DELETE /api/reminders/:id
// @desc    Delete reminder
// @access  Private
router.delete('/:id', requireAuth, deleteReminder);

// @route   PUT /api/reminders/:id/complete
// @desc    Mark reminder as completed
// @access  Private
router.put('/:id/complete', requireAuth, completeReminder);