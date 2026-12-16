/**
 * Whether a medicine is one a person is allergic to, from the allergies written on their profile ("Penicillin, peanuts"). A medicine
 * matches an allergy by its name or ingredient, and by the medicine families people are usually allergic to (an allergy to penicillin
 * covers amoxicillin and Augmentin; to NSAIDs, ibuprofen and aspirin; to sulfa, co-trimoxazole). Returns the allergy it matches, as
 * written, or null. It only warns: whether to give it anyway is the parent's (and the doctor's) decision.
 */

const FAMILIES: Record<string, string[]> = {
  penicillin: ['penicillin', 'amoxicillin', 'amoxycillin', 'ampicillin', 'augmentin', 'amoxiclav', 'cloxacillin', 'flucloxacillin', 'clamoxyl'],
  nsaid: ['ibuprofen', 'aspirin', 'diclofenac', 'naproxen', 'mefenamic', 'ketoprofen', 'brufen', 'nurofen', 'advil', 'ponstan'],
  sulfa: ['sulfa', 'sulfamethoxazole', 'co-trimoxazole', 'cotrimoxazole', 'bactrim', 'septrin'],
  paracetamol: ['paracetamol', 'acetaminophen', 'panadol', 'tylenol', 'efferalgan', 'doliprane'],
  cephalosporin: ['cefalexin', 'cephalexin', 'cefixime', 'cefuroxime', 'ceftriaxone', 'cefaclor', 'cefadroxil', 'cefpodoxime'],
  macrolide: ['erythromycin', 'azithromycin', 'clarithromycin', 'zithromax'],
};
/** Words for a medicine family as people write an allergy ("NSAIDs", "sulfa drugs", "acetaminophen"). */
const FAMILY_WORDS: [RegExp, string][] = [
  [/penicil|amoxi|ampici|augmentin/, 'penicillin'],
  [/nsaid|ibuprofen|aspirin|anti-?inflam/, 'nsaid'],
  [/sulfa|sulpha|sulfon/, 'sulfa'],
  [/paracetamol|acetaminophen/, 'paracetamol'],
  [/cephalo|cefa|cefi|cefu|ceph/, 'cephalosporin'],
  [/macrolide|erythro|azithro|clarithro/, 'macrolide'],
];

/** Medicine and allergy words as they are written in Khmer, read as their usual spelling, so a Khmer allergy list matches too. */
const KHMER: [RegExp, string][] = [
  [/ប៉េនីស៊ីលីន|ប៉េនីសុីលីន|ប៉ានីស៊ីលីន/g, ' penicillin '],
  [/អាម៉ុកស៊ីស៊ីលីន|អាម៉ុកសុីសុីលីន|អាម៉ុកស៊ី/g, ' amoxicillin '],
  [/ប៉ារ៉ាសេតាម៉ុល|ប៉ារ៉ាសេតាមុល|ប៉ាណាដុល/g, ' paracetamol '],
  [/អ៊ីប៊ុយប្រូហ្វែន|អ៊ីប៊ុយប្រូហ្វេន|ប៊្រូហ្វែន/g, ' ibuprofen '],
  [/អាស្ពីរីន/g, ' aspirin '],
  [/ស៊ុលហ្វា|សុលហ្វា/g, ' sulfa '],
  [/អេរីត្រូម៉ៃស៊ីន/g, ' erythromycin '],
  [/អាហ្ស៊ីត្រូម៉ៃស៊ីន/g, ' azithromycin '],
  [/ម៉េត្រូនីដាហ្សូល/g, ' metronidazole '],
];

const norm = (s: string | null | undefined) =>
  KHMER.reduce((text, [re, word]) => text.replace(re, word), s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '');
/** Khmer words left after the known ones were read (any other medicine written in Khmer), compared as they are. */
const KHMER_NOT_A_MEDICINE = new Set(['នឹង', 'ចំពោះ', 'ថ្នាំ', 'ប្រភេទ', 'ធ្ងន់', 'ស្រាល', 'រមាស់', 'កន្ទួល', 'ហើម', 'គ្មាន']);
const khmerWords = (s: string) => s.split(/[\s,.;:()[\]/]+|និង/).filter((w) => /[ក-៿]/.test(w) && w.length >= 3 && !KHMER_NOT_A_MEDICINE.has(w));

/** Words that say something about an allergy, not what it is to ("Allergies: metronidazole (severe rash)"). */
const NOT_A_MEDICINE = new Set([
  'allergy',
  'allergies',
  'allergic',
  'severe',
  'mild',
  'rash',
  'rashes',
  'hives',
  'reaction',
  'reactions',
  'drug',
  'drugs',
  'medicine',
  'medicines',
  'antibiotic',
  'antibiotics',
  'swelling',
  'itching',
  'vomiting',
  'known',
  'none',
  'with',
  'from',
  'only',
]);

export const allergyHit = (allergies: string | null | undefined, name: string, generic?: string | null): string | null => {
  const medicine = `${norm(name)} ${norm(generic)}`;
  if (!medicine.trim()) return null;
  for (const raw of (allergies ?? '').split(/[,;\n/]+|\band\b|និង/)) {
    const allergy = raw.trim();
    // Each word of it on its own (letters only, 4 or more), so "Metronidazole (rash)" and "Allergies: metronidazole" still match.
    const words = norm(allergy)
      .replace(/អាលែហ្ស៊ី|អាលែហ្សី|ប្រតិកម្ម/g, ' ')
      .split(/[^a-z-]+/)
      .map((w) => w.replace(/^-+|-+$/g, ''))
      .filter((w) => w.length >= 4 && !NOT_A_MEDICINE.has(w));
    // Any other word in Khmer (a medicine written in Khmer on both the allergy list and the medicine) is compared as it is.
    for (const word of khmerWords(norm(allergy).replace(/អាលែហ្ស៊ី|អាលែហ្សី|ប្រតិកម្ម/g, ' '))) if (medicine.includes(word)) return allergy;
    for (const word of words) {
      if (medicine.includes(word)) return allergy.replace(/^allerg(y|ies|ic)( to)?\s*:?\s*/i, '') || allergy;
      const family = FAMILY_WORDS.find(([re]) => re.test(word))?.[1];
      if (family && FAMILIES[family].some((m) => medicine.includes(m))) return allergy.replace(/^allerg(y|ies|ic)( to)?\s*:?\s*/i, '') || allergy;
    }
  }
  return null;
};
