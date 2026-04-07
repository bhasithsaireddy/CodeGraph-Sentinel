const express = require('express');
const { translateTexts, validateLanguageCode } = require('../services/translationService');

const router = express.Router();

router.post('/translate', async (req, res, next) => {
  try {
    const {
      texts,
      sourceLanguageCode = 'en-IN',
      targetLanguageCode
    } = req.body || {};

    if (!Array.isArray(texts) || texts.length === 0) {
      return res.status(400).json({
        error: 'texts must be a non-empty array.'
      });
    }

    if (texts.length > 100) {
      return res.status(400).json({
        error: 'texts array cannot exceed 100 items.'
      });
    }

    const safeSource = validateLanguageCode(sourceLanguageCode, 'sourceLanguageCode');
    const safeTarget = validateLanguageCode(targetLanguageCode, 'targetLanguageCode');
    const translations = await translateTexts(texts, safeSource, safeTarget);

    return res.json({
      success: true,
      sourceLanguageCode: safeSource,
      targetLanguageCode: safeTarget,
      translations
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
