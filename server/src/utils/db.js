const mongoose = require('mongoose');
const logger = require('./logger');

const connectDB = async () => {
  try {
    const uri = process.env.MONGODB_URI || 'mongodb+srv://learnupdatedaily_db_user:TBgTdWxbNC0ziIgZ@cimage.tfrrgqz.mongodb.net/';

    mongoose.connection.on('connected', () => logger.info('MongoDB connected'));
    mongoose.connection.on('error', err => logger.error('MongoDB error:', err));
    mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'));

    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
  } catch (err) {
    logger.warn('MongoDB connection failed, running without database:', err.message);
  }
};

module.exports = { connectDB };
