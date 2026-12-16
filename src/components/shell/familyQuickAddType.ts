/**
 * Which quick adds open the family sheets (school, activities, documents, loan payments, goals). Kept apart from the sheets
 * themselves, so the app can tell without loading them: they load the first time one is opened.
 */
export type FamilyQuickAddType = 'Homework' | 'Grade' | 'Activity' | 'Document' | 'LoanPayment' | 'Goal';
const FAMILY_QUICK_ADD: readonly string[] = ['Homework', 'Grade', 'Activity', 'Document', 'LoanPayment', 'Goal'];
export const isFamilyQuickAdd = (type: string): type is FamilyQuickAddType => FAMILY_QUICK_ADD.includes(type);
