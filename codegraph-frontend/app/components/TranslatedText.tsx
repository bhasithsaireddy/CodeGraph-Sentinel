'use client';

import { useEffect, useState } from 'react';
import { translateText } from '../lib/translation';

type TranslatedTextProps = {
  text: string;
  sourceLanguageCode?: string;
  targetLanguageCode: string;
  className?: string;
  as?: 'p' | 'span' | 'div' | 'pre';
};

export default function TranslatedText({
  text,
  sourceLanguageCode = 'en-IN',
  targetLanguageCode,
  className,
  as = 'span'
}: TranslatedTextProps) {
  const [translated, setTranslated] = useState(text);

  useEffect(() => {
    let cancelled = false;

    async function runTranslation() {
      if (!text.trim() || sourceLanguageCode === targetLanguageCode) {
        setTranslated(text);
        return;
      }

      try {
        const nextValue = await translateText(text, sourceLanguageCode, targetLanguageCode);
        if (!cancelled) {
          setTranslated(nextValue);
        }
      } catch {
        if (!cancelled) {
          setTranslated(text);
        }
      }
    }

    void runTranslation();

    return () => {
      cancelled = true;
    };
  }, [text, sourceLanguageCode, targetLanguageCode]);

  const Tag = as;
  return <Tag className={className}>{translated}</Tag>;
}
