const Reminder = require('../models/Reminder');
const Document = require('../models/Document');
const nodemailer = require('nodemailer');

// Configure email transporter (you'll need to set up your email service)
const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || 'smtp.gmail.com',
  port: process.env.SMTP_PORT || 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS
  }
});

// @desc    Create new reminder
// @route   POST /api/reminders
// @access  Private
const createReminder = async (req, res) => {
  try {
    const { documentId, dueDate, title, description, priority } = req.body;
    const userId = req.session.userId;

    // Validation
    if (!documentId || !dueDate || !title) {
      return res.status(400).json({
        success: false,
        message: 'Document ID, due date, and title are required'
      });
    }

    // Verify document exists and belongs to user
    const document = await Document.findOne({ _id: documentId, user: userId });
    if (!document) {
      return res.status(400).json({
        success: false,
        message: 'Document not found or access denied'
      });
    }

    // Validate due date is in the future
    if (new Date(dueDate) <= new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Due date must be in the future'
      });
    }

    // Create reminder
    const reminder = await Reminder.create({
      document: documentId,
      user: userId,
      dueDate: new Date(dueDate),
      title,
      description: description || '',
      priority: priority || 'medium'
    });

    await reminder.populate(['document', 'user'], 'title name email');

    res.status(201).json({
      success: true,
      message: 'Reminder created successfully',
      data: reminder
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error creating reminder',
      error: error.message
    });
  }
};

// @desc    Get all user reminders
// @route   GET /api/reminders
// @access  Private
const getReminders = async (req, res) => {
  try {
    const userId = req.session.userId;
    const { 
      status = 'active', 
      priority, 
      upcoming, 
      page = 1, 
      limit = 10,
      sortBy = 'dueDate',
      sortOrder = 'asc'
    } = req.query;

    // Build query
    let query = { user: userId };
    
    if (status === 'active') {
      query.isActive = true;
      query.dueDate = { $gte: new Date() };
    } else if (status === 'overdue') {
      query.isActive = true;
      query.dueDate = { $lt: new Date() };
    } else if (status === 'completed') {
      query.isActive = false;
    }

    if (priority) {
      query.priority = priority;
    }

    if (upcoming) {
      const days = parseInt(upcoming);
      const futureDate = new Date();
      futureDate.setDate(futureDate.getDate() + days);
      query.dueDate = { 
        $gte: new Date(),
        $lte: futureDate 
      };
    }

    // Pagination and sorting
    const skip = (page - 1) * limit;
    const sort = {};
    sort[sortBy] = sortOrder === 'desc' ? -1 : 1;

    const reminders = await Reminder.find(query)
      .populate('document', 'title fileName category')
      .populate({
        path: 'document',
        populate: {
          path: 'category',
          select: 'name color'
        }
      })
      .sort(sort)
      .limit(limit * 1)
      .skip(skip);

    const total = await Reminder.countDocuments(query);

    res.status(200).json({
      success: true,
      data: {
        reminders,
        pagination: {
          current: page,
          total: Math.ceil(total / limit),
          count: reminders.length,
          totalReminders: total
        }
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching reminders',
      error: error.message
    });
  }
};

// @desc    Get single reminder
// @route   GET /api/reminders/:id
// @access  Private
const getReminder = async (req, res) => {
  try {
    const userId = req.session.userId;
    const reminderId = req.params.id;

    const reminder = await Reminder.findOne({ _id: reminderId, user: userId })
      .populate('document', 'title fileName category fileURL')
      .populate({
        path: 'document',
        populate: {
          path: 'category',
          select: 'name color'
        }
      });

    if (!reminder) {
      return res.status(404).json({
        success: false,
        message: 'Reminder not found'
      });
    }

    res.status(200).json({
      success: true,
      data: reminder
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching reminder',
      error: error.message
    });
  }
};

// @desc    Update reminder
// @route   PUT /api/reminders/:id
// @access  Private
const updateReminder = async (req, res) => {
  try {
    const userId = req.session.userId;
    const reminderId = req.params.id;
    const { dueDate, title, description, priority, isActive } = req.body;

    const reminder = await Reminder.findOne({ _id: reminderId, user: userId });
    if (!reminder) {
      return res.status(404).json({
        success: false,
        message: 'Reminder not found'
      });
    }

    // Validate due date if provided
    if (dueDate && new Date(dueDate) <= new Date()) {
      return res.status(400).json({
        success: false,
        message: 'Due date must be in the future'
      });
    }

    // Update fields
    reminder.dueDate = dueDate ? new Date(dueDate) : reminder.dueDate;
    reminder.title = title || reminder.title;
    reminder.description = description !== undefined ? description : reminder.description;
    reminder.priority = priority || reminder.priority;
    reminder.isActive = isActive !== undefined ? isActive : reminder.isActive;

    // Reset notification if reminder is reactivated or date changed
    if ((isActive === true && !reminder.isActive) || 
        (dueDate && dueDate !== reminder.dueDate)) {
      reminder.notificationSent = false;
      reminder.notificationSentAt = undefined;
    }

    await reminder.save();
    await reminder.populate('document', 'title fileName category');

    res.status(200).json({
      success: true,
      message: 'Reminder updated successfully',
      data: reminder
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error updating reminder',
      error: error.message
    });
  }
};

// @desc    Delete reminder
// @route   DELETE /api/reminders/:id
// @access  Private
const deleteReminder = async (req, res) => {
  try {
    const userId = req.session.userId;
    const reminderId = req.params.id;

    const reminder = await Reminder.findOne({ _id: reminderId, user: userId });
    if (!reminder) {
      return res.status(404).json({
        success: false,
        message: 'Reminder not found'
      });
    }

    await Reminder.findByIdAndDelete(reminderId);

    res.status(200).json({
      success: true,
      message: 'Reminder deleted successfully'
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error deleting reminder',
      error: error.message
    });
  }
};

// @desc    Mark reminder as completed
// @route   PUT /api/reminders/:id/complete
// @access  Private
const completeReminder = async (req, res) => {
  try {
    const userId = req.session.userId;
    const reminderId = req.params.id;

    const reminder = await Reminder.findOne({ _id: reminderId, user: userId });
    if (!reminder) {
      return res.status(404).json({
        success: false,
        message: 'Reminder not found'
      });
    }

    reminder.isActive = false;
    await reminder.save();

    res.status(200).json({
      success: true,
      message: 'Reminder marked as completed',
      data: reminder
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error completing reminder',
      error: error.message
    });
  }
};

// @desc    Send reminder notification
// @route   POST /api/reminders/:id/notify
// @access  Private
const sendNotification = async (req, res) => {
  try {
    const userId = req.session.userId;
    const reminderId = req.params.id;

    const reminder = await Reminder.findOne({ _id: reminderId, user: userId })
      .populate('document', 'title fileName')
      .populate('user', 'name email');

    if (!reminder) {
      return res.status(404).json({
        success: false,
        message: 'Reminder not found'
      });
    }

    // Check if notification already sent
    if (reminder.notificationSent) {
      return res.status(400).json({
        success: false,
        message: 'Notification already sent for this reminder'
      });
    }

    // Prepare email content
    const emailContent = {
      from: process.env.SMTP_FROM || 'noreply@docmanager.com',
      to: reminder.user.email,
      subject: `Reminder: ${reminder.title}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #333;">Document Reminder</h2>
          <p>Hello ${reminder.user.name},</p>
          <p>This is a reminder about your document:</p>
          
          <div style="background-color: #f8f9fa; padding: 20px; border-radius: 5px; margin: 20px 0;">
            <h3 style="margin-top: 0; color: #007bff;">${reminder.title}</h3>
            <p><strong>Document:</strong> ${reminder.document.title}</p>
            <p><strong>Due Date:</strong> ${reminder.dueDate.toLocaleDateString()}</p>
            <p><strong>Priority:</strong> ${reminder.priority.toUpperCase()}</p>
            ${reminder.description ? `<p><strong>Description:</strong> ${reminder.description}</p>` : ''}
          </div>
          
          <p>Please take the necessary action for this document.</p>
          <p>Best regards,<br>Document Manager Team</p>
        </div>
      `
    };

    // Send email
    await transporter.sendMail(emailContent);

    // Update reminder status
    reminder.notificationSent = true;
    reminder.notificationSentAt = new Date();
    await reminder.save();

    res.status(200).json({
      success: true,
      message: 'Notification sent successfully',
      data: {
        sentTo: reminder.user.email,
        sentAt: reminder.notificationSentAt
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error sending notification',
      error: error.message
    });
  }
};

// @desc    Get reminder statistics
// @route   GET /api/reminders/stats
// @access  Private
const getReminderStats = async (req, res) => {
  try {
    const userId = req.session.userId;
    const now = new Date();

    const stats = await Reminder.aggregate([
      { $match: { user: userId } },
      {
        $facet: {
          total: [{ $count: "count" }],
          active: [
            { $match: { isActive: true, dueDate: { $gte: now } } },
            { $count: "count" }
          ],
          overdue: [
            { $match: { isActive: true, dueDate: { $lt: now } } },
            { $count: "count" }
          ],
          completed: [
            { $match: { isActive: false } },
            { $count: "count" }
          ],
          upcoming: [
            { 
              $match: { 
                isActive: true, 
                dueDate: { 
                  $gte: now,
                  $lte: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) // Next 7 days
                } 
              } 
            },
            { $count: "count" }
          ],
          byPriority: [
            { $match: { isActive: true } },
            { $group: { _id: "$priority", count: { $sum: 1 } } }
          ]
        }
      }
    ]);

    const result = {
      total: stats[0].total[0]?.count || 0,
      active: stats[0].active[0]?.count || 0,
      overdue: stats[0].overdue[0]?.count || 0,
      completed: stats[0].completed[0]?.count || 0,
      upcoming: stats[0].upcoming[0]?.count || 0,
      byPriority: stats[0].byPriority.reduce((acc, item) => {
        acc[item._id] = item.count;
        return acc;
      }, { low: 0, medium: 0, high: 0 })
    };

    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error fetching reminder statistics',
      error: error.message
    });
  }
};

// @desc    Check and send due reminders (for cron job)
// @route   POST /api/reminders/check-due
// @access  Private (should be called by cron job)
const checkDueReminders = async (req, res) => {
  try {
    const now = new Date();
    const reminderTime = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 hours from now

    // Find reminders due within 24 hours that haven't been notified
    const dueReminders = await Reminder.find({
      isActive: true,
      dueDate: { $lte: reminderTime, $gte: now },
      notificationSent: false
    })
    .populate('document', 'title fileName')
    .populate('user', 'name email');

    const notifications = [];

    for (const reminder of dueReminders) {
      try {
        const emailContent = {
          from: process.env.SMTP_FROM || 'noreply@docmanager.com',
          to: reminder.user.email,
          subject: `Reminder Due: ${reminder.title}`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
              <h2 style="color: #dc3545;">Reminder Due Soon</h2>
              <p>Hello ${reminder.user.name},</p>
              <p>This reminder is due within 24 hours:</p>
              
              <div style="background-color: #fff3cd; padding: 20px; border-radius: 5px; margin: 20px 0; border-left: 4px solid #ffc107;">
                <h3 style="margin-top: 0; color: #856404;">${reminder.title}</h3>
                <p><strong>Document:</strong> ${reminder.document.title}</p>
                <p><strong>Due Date:</strong> ${reminder.dueDate.toLocaleString()}</p>
                <p><strong>Priority:</strong> ${reminder.priority.toUpperCase()}</p>
                ${reminder.description ? `<p><strong>Description:</strong> ${reminder.description}</p>` : ''}
              </div>
              
              <p style="color: #dc3545;"><strong>Please take immediate action for this document.</strong></p>
              <p>Best regards,<br>Document Manager Team</p>
            </div>
          `
        };

        await transporter.sendMail(emailContent);

        // Update reminder
        reminder.notificationSent = true;
        reminder.notificationSentAt = new Date();
        await reminder.save();

        notifications.push({
          reminderId: reminder._id,
          email: reminder.user.email,
          title: reminder.title,
          status: 'sent'
        });
      } catch (emailError) {
        notifications.push({
          reminderId: reminder._id,
          email: reminder.user.email,
          title: reminder.title,
          status: 'failed',
          error: emailError.message
        });
      }
    }

    res.status(200).json({
      success: true,
      message: `Processed ${dueReminders.length} due reminders`,
      data: {
        totalProcessed: dueReminders.length,
        notifications
      }
    });
  } catch (error) {
    res.status(500).json({
      success: false,
      message: 'Server error checking due reminders',
      error: error.message
    });
  }
};

module.exports = {
  createReminder,
  getReminders,
  getReminder,
  updateReminder,
  deleteReminder,
  completeReminder,
  sendNotification,
  getReminderStats,
  checkDueReminders
};