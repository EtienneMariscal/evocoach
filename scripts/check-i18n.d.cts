export type CheckI18nOptions = {
  /** Raíz del proyecto (por defecto, el directorio actual). */
  root?: string;
  srcDir?: string;
  localesDir?: string;
  baseLanguage?: string;
  defaultNS?: string;
  dynamicPrefixes?: string[];
};

export type CheckI18nResult = {
  errors: string[];
  used: number;
  defined: number;
};

export function checkI18n(options?: CheckI18nOptions): CheckI18nResult;
export function normalizeKey(key: string): string;
