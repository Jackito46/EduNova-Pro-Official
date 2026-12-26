/**
 * Formate le nom de l'élève : NOM en majuscules, Prénom en Capital Case.
 */
export const formatClassName = (name: string, schoolType?: string) => {
  if (schoolType !== 'UNIVERSITY' && schoolType !== 'PROFESSIONAL') return name;
  let cleanName = name.replace(
    /\s*(I|II|III|IV|V|VI|\d+|Année \d+|Niveau \d+|Niveau [IVX]+|\(L\d+\)|Licence \d+|Master \d+)\s*$/i,
    "",
  );
  cleanName = cleanName.replace(/^(licence|master|dipl[ôo]me|certificat)\s*(en|de)?\s*/i, "");
  return cleanName.trim() || name;
};

/**
 * Met en majuscule la première lettre de chaque mot ou sous-mot composé (ex: "carl-henry" -> "Carl-Henry", "jean-baptiste" -> "Jean-Baptiste")
 */
export const capitalizeWordOrCompound = (str: string): string => {
  if (!str) return '';
  return str
    .split(' ')
    .map(chunk => 
      chunk
        .split('-')
        .map(sub => 
          sub
            .split("'")
            .map(part => part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : '')
            .join("'")
        )
        .join('-')
    )
    .join(' ');
};

export const formatStudentName = (lastName?: string | null, firstName?: string | null) => {
  const formattedLastName = (lastName || '').trim().toUpperCase();
  const formattedFirstName = capitalizeWordOrCompound(firstName || '');
  
  return {
    lastName: formattedLastName,
    firstName: formattedFirstName,
    fullName: `${formattedLastName} ${formattedFirstName}`.trim()
  };
};

/**
 * Formate un nom complet : NOM en majuscules, Prénom en Capital Case.
 * Conforme aux standards des écoles classiques (NOM Prénom).
 */
export const formatFullName = (fullName?: string | null) => {
  if (!fullName) return '';
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].toUpperCase();
  
  // Chercher si un mot est déjà entièrement en majuscules (>= 2 lettres, hors tirets simples)
  const allCapsIndex = parts.findIndex(p => p === p.toUpperCase() && p.length > 1 && !p.includes('-'));
  if (allCapsIndex !== -1) {
    const lastName = parts[allCapsIndex].toUpperCase();
    const otherParts = parts.filter((_, idx) => idx !== allCapsIndex);
    const firstNames = capitalizeWordOrCompound(otherParts.join(' '));
    return `${lastName} ${firstNames}`.trim();
  }

  // Convention scolaire classique : premier mot = Nom de famille, reste = Prénom(s)
  const lastName = parts[0].toUpperCase();
  const firstNames = capitalizeWordOrCompound(parts.slice(1).join(' '));
    
  return `${lastName} ${firstNames}`.trim();
};

/**
 * Met une chaîne en Capital Case (ex: "jean paul" -> "Jean Paul")
 */
export const toTitleCase = (str: string) => {
  return (str || '')
    .trim()
    .toLowerCase()
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};

/**
 * Met une chaîne en MAJUSCULES
 */
export const toUpperCase = (str: string) => {
  return (str || '').trim().toUpperCase();
};

/**
 * Retourne un déterminant défini grammaticalement correct selon le mot fourni (ex: "la matière", "le cours", "l'élève").
 */
export const getDefiniteArticle = (word: string, capitalized: boolean = false) => {
  const lower = (word || '').trim().toLowerCase();
  if (!lower) return '';

  const startsWithVowel = /^[aeiouyéèêëàâîïôûù]/i.test(lower);
  const isMasculine = ['cours', 'module', 'domaine', 'programme', 'sujet', 'travail', 'élève', 'étudiant', 'enseignant', 'professeur'].includes(lower);

  if (startsWithVowel) {
    return capitalized ? "L'" : "l'";
  }
  if (isMasculine) {
    return capitalized ? 'Le' : 'le';
  }
  return capitalized ? 'La' : 'la';
};

/**
 * Combine une action avec le terme ajusté selon la terminologie (ex: "Mettre à jour la matière", "Enregistrer le cours").
 */
export const formatActionWithTerminology = (
  action: 'UPDATE' | 'CREATE' | 'DELETE' | 'REMOVE' | 'SELECT' | 'IDENTIFY',
  term: string
) => {
  const lower = (term || '').trim().toLowerCase();
  const article = getDefiniteArticle(term, false);
  const space = article.endsWith("'") ? '' : ' ';

  switch (action) {
    case 'UPDATE':
      return `Mettre à jour ${article}${space}${lower}`;
    case 'CREATE':
      return `Enregistrer ${article}${space}${lower}`;
    case 'DELETE':
    case 'REMOVE':
      return `Retirer ${article}${space}${lower}`;
    case 'SELECT':
      return `Sélectionner ${article}${space}${lower}`;
    case 'IDENTIFY':
      return `Identifier ${article}${space}${lower}`;
    default:
      return `${action} ${article}${space}${lower}`;
  }
};

const DATE_ONLY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse une date en évitant le décalage UTC des chaînes SQL DATE ("YYYY-MM-DD").
 * En JavaScript, new Date("2026-12-26") est interprété en minuit UTC, ce qui
 * affiche le 25/12/2026 à 19h en Haïti (UTC-5).
 */
export const parseLocalDate = (value?: string | Date | null): Date | null => {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  const raw = String(value).trim();
  const dateOnlyMatch = raw.match(DATE_ONLY_REGEX);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const local = new Date(year, month - 1, day);
    return Number.isNaN(local.getTime()) ? null : local;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

/**
 * Formate une date (YYYY-MM-DD ou ISO timestamp) sans décalage de fuseau horaire.
 */
export const formatLocalDate = (
  value?: string | Date | null,
  options?: Intl.DateTimeFormatOptions,
  fallback = ''
): string => {
  const parsed = parseLocalDate(value);
  if (!parsed) return fallback;
  return parsed.toLocaleDateString('fr-FR', options);
};

/**
 * Formate une date et heure si un horodatage réel est fourni ;
 * si la valeur est une date seule (YYYY-MM-DD), affiche uniquement la date
 * pour ne pas inventer un horaire décalé (ex: 19:00 en UTC-5).
 */
export const formatLocalDateTime = (
  value?: string | Date | null,
  fallback = ''
): string => {
  if (!value) return fallback;
  if (typeof value === 'string' && DATE_ONLY_REGEX.test(value.trim())) {
    return formatLocalDate(value, { day: '2-digit', month: '2-digit', year: 'numeric' }, fallback);
  }
  const parsed = parseLocalDate(value);
  if (!parsed) return fallback;
  return parsed.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
};

/**
 * Retourne la date locale courante au format YYYY-MM-DD dans le fuseau d'Haïti
 * (America/Port-au-Prince) afin d'éviter le passage prématuré au lendemain UTC.
 */
export const getHaitiISODate = (date: Date = new Date()): string => {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Port-au-Prince',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(date);
  } catch {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
};

