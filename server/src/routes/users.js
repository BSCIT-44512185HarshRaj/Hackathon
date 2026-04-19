const express = require('express');
const User = require('../models/User');
const { authenticate } = require('../middleware/auth');
const router = express.Router();

router.use(authenticate);

// Search users
router.get('/search', async (req, res, next) => {
  try {
    const { q } = req.query;
    if (!q || q.length < 2) {
      return res.json({ success: true, data: [] });
    }

    const users = await User.find({
      $or: [
        { name: { $regex: q, $options: 'i' } },
        { email: { $regex: q, $options: 'i' } },
      ],
      _id: { $ne: req.user._id },
    }).select('name email color avatar isOnline').limit(10);

    res.json({ success: true, data: users });
  } catch (err) {
    next(err);
  }
});

// Update profile
router.patch('/me', async (req, res, next) => {
  try {
    const { name, color } = req.body;
    const update = {};
    if (name) update.name = name;
    if (color) update.color = color;

    const user = await User.findByIdAndUpdate(req.user._id, update, { new: true });
    res.json({ success: true, user });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
