/** Gönderi çevirisinde sunulan diller. `english`: modele söylenen ad. */
export interface Language {
  id: string;
  label: string;
  english: string;
}

export const LANGUAGES: readonly Language[] = [
  { id: 'en', label: 'İngilizce', english: 'English' },
  { id: 'tr', label: 'Türkçe', english: 'Turkish' },
  { id: 'de', label: 'Almanca', english: 'German' },
  { id: 'fr', label: 'Fransızca', english: 'French' },
  { id: 'es', label: 'İspanyolca', english: 'Spanish' },
  { id: 'it', label: 'İtalyanca', english: 'Italian' },
  { id: 'ar', label: 'Arapça', english: 'Arabic' },
  { id: 'ru', label: 'Rusça', english: 'Russian' },
  { id: 'nl', label: 'Felemenkçe', english: 'Dutch' },
];

export function getLanguage(id: unknown): Language | undefined {
  return LANGUAGES.find((language) => language.id === id);
}
