const express = require('express');
const router = express.Router();
const auth = require('../middleware/auth');
const Preference = require('../models/Preference');

// @route   GET /api/preferences
// @desc    Get currently logged-in user's preference list strictly from Cloud DB
router.get('/', auth, async (req, res) => {
  try {
    const pref = await Preference.findOne({ userId: req.user.id });
    if (!pref) {
      // Agar cloud par koi data nahi hai toh empty list bhejo (jaise pure new user ke liye)
      return res.status(200).json({ success: true, data: [] });
    }
    return res.status(200).json({ success: true, data: pref.choices });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Cloud fetch error.' });
  }
});

// @route   POST /api/preferences/sync
// @desc    Save/Sync entire preference list to Cloud MongoDB
router.post('/sync', auth, async (req, res) => {
  const { choices } = req.body || {};
  if (!Array.isArray(choices)) {
    return res.status(400).json({ success: false, message: 'Choices must be an array.' });
  }
  if (choices.length > 300) {
    return res.status(400).json({ success: false, message: 'Preference list cannot exceed 300 choices.' });
  }
  const sanitizedChoices = [];
  for (const c of choices) {
    if (
      !c || typeof c !== 'object' ||
      typeof c.collegeCode !== 'string' || !c.collegeCode.trim() ||
      typeof c.collegeName !== 'string' || !c.collegeName.trim() ||
      typeof c.branchCode !== 'string' || !c.branchCode.trim() ||
      typeof c.branchName !== 'string' || !c.branchName.trim()
    ) {
      return res.status(400).json({ success: false, message: 'Each choice must include valid string collegeCode, collegeName, branchCode, and branchName.' });
    }
    sanitizedChoices.push({
      collegeCode: c.collegeCode.trim().slice(0, 20),
      collegeName: c.collegeName.trim().slice(0, 200),
      branchCode: c.branchCode.trim().slice(0, 30),
      branchName: c.branchName.trim().slice(0, 150),
      city: typeof c.city === 'string' ? c.city.trim().slice(0, 100) : undefined,
      status: typeof c.status === 'string' ? c.status.trim().slice(0, 80) : undefined,
      recommendationType: typeof c.recommendationType === 'string' ? c.recommendationType.trim().slice(0, 20) : undefined
    });
  }
  try {
    let pref = await Preference.findOne({ userId: req.user.id });
    
    if (pref) {
      // Agar pehle se list hai toh overwrite/update kar do new states se
      pref.choices = sanitizedChoices;
      pref.updatedAt = Date.now();
    } else {
      // Naya user hai toh database mein pehli fresh preference entry banao
      pref = new Preference({
        userId: req.user.id,
        choices: sanitizedChoices
      });
    }
    await pref.save();
    return res.status(200).json({ success: true, message: 'Preferences synced to Cloud!' });
  } catch (err) {
    return res.status(500).json({ success: false, message: 'Cloud synchronization failed.' });
  }
});

module.exports = router;