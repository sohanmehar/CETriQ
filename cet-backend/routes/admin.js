const express = require('express');
const crypto = require('crypto');
const mongoose = require('mongoose');
const router = express.Router();
const auth = require('../middleware/auth');
const requireAdmin = require('../middleware/adminAuth');
const { isNonEmptyString, isValidPercentile, escapeRegex } = require('../utils/validators');

const ALLOWED_TIERS = {
  Elite: 95,
  'Tier 1': 85,
  'Tier 2': 70,
  Premier: 90,
  Strong: 80,
  Good: 65,
  Developing: 50,
  Emerging: 40
};

function deriveBranchCode(collegeCode, branchName) {
  const hash = crypto
    .createHash('sha1')
    .update(`${collegeCode}:${branchName.toLowerCase().trim()}`)
    .digest('hex')
    .slice(0, 6);
  return `${collegeCode}_${hash}`;
}

// Protect all admin routes with JWT auth + server-side DB role check
router.use(auth, requireAdmin);

// @route   POST /api/admin/colleges/add
// @desc    Upsert college, branch, and round-wise cutoff records (admin only)
router.post('/colleges/add', async (req, res) => {
  const {
    collegeCode,
    collegeName,
    branchCode,
    branchName,
    city,
    status,
    tierLabel,
    category,
    year,
    rounds
  } = req.body || {};

  const rawCollegeCode = typeof collegeCode === 'string' || typeof collegeCode === 'number'
    ? String(collegeCode).trim()
    : '';
  if (!rawCollegeCode || !/^\d{4,6}$/.test(rawCollegeCode)) {
    return res.status(400).json({ success: false, message: 'A valid numeric DTE collegeCode (4-6 digits) is required.' });
  }
  if (!isNonEmptyString(collegeName, 200)) {
    return res.status(400).json({ success: false, message: 'collegeName is required.' });
  }
  if (!isNonEmptyString(branchName, 150)) {
    return res.status(400).json({ success: false, message: 'branchName is required.' });
  }
  if (!isNonEmptyString(city, 100)) {
    return res.status(400).json({ success: false, message: 'city is required.' });
  }

  const normalizedCollegeCode = rawCollegeCode.padStart(5, '0');
  const normalizedBranchName = branchName.trim();
  const normalizedCity = city.trim();
  const normalizedStatus = isNonEmptyString(status, 80) ? status.trim() : 'Unaided - Autonomous';
  const normalizedTier = isNonEmptyString(tierLabel, 40) && Object.prototype.hasOwnProperty.call(ALLOWED_TIERS, tierLabel.trim())
    ? tierLabel.trim()
    : 'Good';
  const tierScore = ALLOWED_TIERS[normalizedTier] || 65;
  const normalizedCategory = isNonEmptyString(category, 30) ? category.trim().toUpperCase() : 'GOPENS';
  const normalizedYear = Number.isInteger(Number(year)) && Number(year) >= 2000 && Number(year) <= 2100
    ? Number(year)
    : new Date().getFullYear();

  const validRounds = [];
  if (rounds !== undefined) {
    if (!Array.isArray(rounds)) {
      return res.status(400).json({ success: false, message: 'rounds must be an array.' });
    }
    for (const r of rounds) {
      const roundNum = Number(r?.round);
      if (!Number.isInteger(roundNum) || roundNum < 1 || roundNum > 4) {
        return res.status(400).json({ success: false, message: 'Each round must be an integer between 1 and 4.' });
      }
      if (!isValidPercentile(r?.percentile)) {
        return res.status(400).json({ success: false, message: `Invalid percentile for round ${roundNum}.` });
      }
      validRounds.push({ round: roundNum, percentile: Number(r.percentile) });
    }
  }

  let session;
  let normalizedBranchCode;

  try {
    const database = mongoose.connection.db;
    session = await mongoose.startSession();

    await session.withTransaction(async () => {
      // Reuse existing branchCode when a branch with the same name already exists for this college
      if (isNonEmptyString(branchCode, 30)) {
        normalizedBranchCode = branchCode.trim();
      } else {
        const existingBranch = await database.collection('branches').findOne(
          {
            collegeCode: normalizedCollegeCode,
            branchName: { $regex: new RegExp(`^${escapeRegex(normalizedBranchName)}$`, 'i') }
          },
          { session }
        );
        normalizedBranchCode = existingBranch?.branchCode || deriveBranchCode(normalizedCollegeCode, normalizedBranchName);
      }

      await database.collection('colleges').updateOne(
        { collegeCode: normalizedCollegeCode },
        {
          $set: {
            collegeCode: normalizedCollegeCode,
            collegeName: collegeName.trim(),
            city: normalizedCity,
            district: normalizedCity,
            status: normalizedStatus,
            tierLabel: normalizedTier,
            tierScore
          }
        },
        { upsert: true, session }
      );

      await database.collection('branches').updateOne(
        { collegeCode: normalizedCollegeCode, branchCode: normalizedBranchCode },
        {
          $set: {
            collegeCode: normalizedCollegeCode,
            branchCode: normalizedBranchCode,
            branchName: normalizedBranchName
          }
        },
        { upsert: true, session }
      );

      if (validRounds.length > 0) {
        const cutoffOps = validRounds.map((r) => ({
          updateOne: {
            filter: {
              collegeCode: normalizedCollegeCode,
              branchCode: normalizedBranchCode,
              year: normalizedYear,
              round: r.round,
              category: normalizedCategory
            },
            update: {
              $set: {
                collegeCode: normalizedCollegeCode,
                branchCode: normalizedBranchCode,
                branchName: normalizedBranchName,
                year: normalizedYear,
                round: r.round,
                category: normalizedCategory,
                percentile: r.percentile
              }
            },
            upsert: true
          }
        }));
        await database.collection('cutoffs').bulkWrite(cutoffOps, { ordered: false, session });
      }
    });

    return res.status(200).json({
      success: true,
      message: `Records saved for college ${normalizedCollegeCode}.`,
      data: {
        collegeCode: normalizedCollegeCode,
        branchCode: normalizedBranchCode,
        roundsSaved: validRounds.length
      }
    });
  } catch (err) {
    console.error('Admin college add failure:', err.message);
    return res.status(500).json({ success: false, message: 'Failed to save college records.' });
  } finally {
    if (session) {
      await session.endSession();
    }
  }
});

module.exports = router;
