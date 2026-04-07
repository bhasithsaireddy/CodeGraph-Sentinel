const axios = require('axios');

const SARVAM_TRANSLATE_URL = 'https://api.sarvam.ai/translate';
const DEFAULT_MODEL = process.env.SARVAM_TRANSLATE_MODEL || 'sarvam-translate:v1';
const DEFAULT_MODE = process.env.SARVAM_TRANSLATE_MODE || 'formal';
const DEFAULT_NUMERALS = process.env.SARVAM_TRANSLATE_NUMERALS || 'international';
const MAX_INPUT_CHARS = 1800;

const SUPPORTED_LANGUAGE_CODES = new Set([
  'en-IN',
  'hi-IN',
  'ta-IN',
  'te-IN',
  'kn-IN',
  'ml-IN',
  'bn-IN',
  'mr-IN',
  'gu-IN',
  'pa-IN',
  'od-IN',
  'as-IN'
]);

function getSarvamApiKey() {
  const apiKey = String(process.env.SARVAM_API_KEY || '').trim();
  if (!apiKey) {
    const error = new Error('SARVAM_API_KEY is missing in .env');
    error.statusCode = 500;
    throw error;
  }

  return apiKey;
}

function validateLanguageCode(languageCode, fieldName) {
  const normalized = String(languageCode || '').trim();
  if (!SUPPORTED_LANGUAGE_CODES.has(normalized)) {
    const error = new Error(
      `${fieldName} must be one of: ${[...SUPPORTED_LANGUAGE_CODES].join(', ')}`
    );
    error.statusCode = 400;
    throw error;
  }

  return normalized;
}

function chunkText(text, maxLength = MAX_INPUT_CHARS) {
  const normalized = String(text || '');
  if (!normalized) {
    return [''];
  }

  if (normalized.length <= maxLength) {
    return [normalized];
  }

  const chunks = [];
  let remaining = normalized;

  while (remaining.length > maxLength) {
    let cutIndex = remaining.lastIndexOf('\n\n', maxLength);
    if (cutIndex < Math.floor(maxLength * 0.45)) {
      cutIndex = remaining.lastIndexOf('. ', maxLength);
    }
    if (cutIndex < Math.floor(maxLength * 0.45)) {
      cutIndex = remaining.lastIndexOf(' ', maxLength);
    }
    if (cutIndex < Math.floor(maxLength * 0.45)) {
      cutIndex = maxLength;
    }

    const chunk = remaining.slice(0, cutIndex).trim();
    chunks.push(chunk);
    remaining = remaining.slice(cutIndex).trimStart();
  }

  if (remaining) {
    chunks.push(remaining);
  }

  return chunks.filter((chunk) => chunk.length > 0);
}

function normalizeSarvamError(error, fallbackMessage) {
  if (error.response) {
    const statusCode = Number(error.response.status) || 500;
    const apiError = error.response.data?.error;
    const message =
      apiError?.message ||
      error.response.data?.message ||
      fallbackMessage;
    const normalized = new Error(message);
    normalized.statusCode = statusCode;
    normalized.details = apiError || error.response.data || null;
    return normalized;
  }

  const normalized = new Error(fallbackMessage || error.message || 'Sarvam translation request failed.');
  normalized.statusCode = 500;
  return normalized;
}

async function translateChunk(text, sourceLanguageCode, targetLanguageCode) {
  if (!text || sourceLanguageCode === targetLanguageCode) {
    return text;
  }

  try {
    const response = await axios.post(
      SARVAM_TRANSLATE_URL,
      {
        input: text,
        source_language_code: sourceLanguageCode,
        target_language_code: targetLanguageCode,
        model: DEFAULT_MODEL,
        mode: DEFAULT_MODE,
        numerals_format: DEFAULT_NUMERALS
      },
      {
        headers: {
          'api-subscription-key': getSarvamApiKey(),
          'Content-Type': 'application/json'
        },
        timeout: 30000
      }
    );

    return String(response.data?.translated_text || text);
  } catch (error) {
    throw normalizeSarvamError(error, 'Sarvam translation request failed.');
  }
}

async function translateText(text, sourceLanguageCode, targetLanguageCode) {
  const normalizedText = String(text || '');
  if (!normalizedText.trim()) {
    return normalizedText;
  }

  const safeSource = validateLanguageCode(sourceLanguageCode, 'sourceLanguageCode');
  const safeTarget = validateLanguageCode(targetLanguageCode, 'targetLanguageCode');

  if (safeSource === safeTarget) {
    return normalizedText;
  }

  const chunks = chunkText(normalizedText);
  const translatedChunks = [];

  for (const chunk of chunks) {
    translatedChunks.push(await translateChunk(chunk, safeSource, safeTarget));
  }

  return translatedChunks.join('\n\n');
}

async function translateTexts(texts, sourceLanguageCode, targetLanguageCode) {
  if (!Array.isArray(texts)) {
    const error = new Error('texts must be an array.');
    error.statusCode = 400;
    throw error;
  }

  const results = [];
  for (const text of texts) {
    results.push(await translateText(text, sourceLanguageCode, targetLanguageCode));
  }

  return results;
}

module.exports = {
  SUPPORTED_LANGUAGE_CODES,
  translateText,
  translateTexts,
  validateLanguageCode
};
