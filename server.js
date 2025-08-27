const express = require('express');
const app = express();
require('dotenv').config();
const cors = require('cors');
const mongoose = require('mongoose');
const session = require('express-session');

// Routes
const authRoutes = require('./Routes/authRoutes');
const categoryRoutes = require('./Routes/categoryRoutes');
const documentRoutes = require('./Routes/documentRoutes');
const reminderRoutes = require('./Routes/reminderRoutes');


// Middleware
app.use(cors());
app.use(express.json());
app.use('/uploads', express.static('uploads'));

// Session (required by controllers using req.session)
app.use(session({
  secret: process.env.SESSION_SECRET || 'change_this_secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: false,
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
}));

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/documents', documentRoutes);
if (!reminderRoutes || typeof reminderRoutes !== 'function') {
  console.error('Failed to mount /api/reminders: router export is invalid:', typeof reminderRoutes);
} else {
  app.use('/api/reminders', reminderRoutes);
}

// Health check
app.get('/', (req, res) => {
  res.json({ success: true, message: 'Document Manager API running' });
});

const port = process.env.PORT || 8000;

// MongoDB connection
mongoose.connect(process.env.MONGO_URI)
  .then(() => {
    console.log("Connected to MongoDB");
    app.listen(port, () => console.log(`Server running on port ${port}`));
  })
  .catch((err) => console.error("Could not connect to MongoDB:", err));


