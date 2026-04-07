const API_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000';

const translationCache = new Map<string, string>();

type TranslationResponse = {
  success: boolean;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  translations: string[];
};

function buildCacheKey(text: string, sourceLanguageCode: string, targetLanguageCode: string): string {
  return `${sourceLanguageCode}::${targetLanguageCode}::${text}`;
}

export async function translateTexts(
  texts: string[],
  sourceLanguageCode: string,
  targetLanguageCode: string
): Promise<string[]> {
  const normalizedTexts = texts.map((text) => String(text || ''));

  if (sourceLanguageCode === targetLanguageCode) {
    return normalizedTexts;
  }

  const pendingIndexes: number[] = [];
  const output = [...normalizedTexts];

  normalizedTexts.forEach((text, index) => {
    if (!text.trim()) {
      return;
    }

    const key = buildCacheKey(text, sourceLanguageCode, targetLanguageCode);
    const cached = translationCache.get(key);
    if (cached) {
      output[index] = cached;
      return;
    }

    pendingIndexes.push(index);
  });

  if (pendingIndexes.length === 0) {
    return output;
  }

  const response = await fetch(`${API_URL}/api/i18n/translate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      texts: pendingIndexes.map((index) => normalizedTexts[index]),
      sourceLanguageCode,
      targetLanguageCode
    })
  });

  const body = await response.json() as TranslationResponse | { error?: string };
  if (!response.ok) {
    throw new Error('error' in body && typeof body.error === 'string' ? body.error : 'Translation request failed.');
  }

  pendingIndexes.forEach((index, offset) => {
    const translated = String((body as TranslationResponse).translations[offset] || normalizedTexts[index]);
    const key = buildCacheKey(normalizedTexts[index], sourceLanguageCode, targetLanguageCode);
    translationCache.set(key, translated);
    output[index] = translated;
  });

  return output;
}

export async function translateText(
  text: string,
  sourceLanguageCode: string,
  targetLanguageCode: string
): Promise<string> {
  const [translated] = await translateTexts([text], sourceLanguageCode, targetLanguageCode);
  return translated;
}
