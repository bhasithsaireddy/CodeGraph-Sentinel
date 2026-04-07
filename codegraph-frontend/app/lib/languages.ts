export type AppLanguage = {
  code: string;
  label: string;
};

export const DEFAULT_LANGUAGE_CODE = 'en-IN';

export const LANGUAGE_OPTIONS: AppLanguage[] = [
  { code: 'en-IN', label: 'English' },
  { code: 'hi-IN', label: 'Hindi' },
  { code: 'ta-IN', label: 'Tamil' },
  { code: 'te-IN', label: 'Telugu' },
  { code: 'kn-IN', label: 'Kannada' },
  { code: 'ml-IN', label: 'Malayalam' },
  { code: 'bn-IN', label: 'Bengali' },
  { code: 'mr-IN', label: 'Marathi' },
  { code: 'gu-IN', label: 'Gujarati' },
  { code: 'pa-IN', label: 'Punjabi' },
  { code: 'od-IN', label: 'Odia' },
  { code: 'as-IN', label: 'Assamese' }
];

export function getLanguageLabel(languageCode: string): string {
  return LANGUAGE_OPTIONS.find((item) => item.code === languageCode)?.label || languageCode;
}
