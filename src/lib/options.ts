// Option lists from the product description (section 8: onboarding, section 4: Ask and Give).

export const ROLES = [
  'Resident',
  'Student',
  'Artisan or technician',
  'Professional',
  'Business owner',
  'Creative',
  'NGO or faith worker',
  'Other',
];

export const TRADES = [
  'Plumbing',
  'Electrical',
  'Mechanics',
  'Fashion design',
  'Hair and beauty',
  'Catering',
  'Accounting',
  'Finance',
  'Law',
  'Design',
  'Engineering',
  'Tech',
  'Tutoring',
  'Commerce',
  'Trading',
  'Food business',
  'Health',
  'NGO',
  'Governance',
  'Faith-based organisation',
  'Other',
];

/** Trades someone can hire. Leaves out profile-only choices like governance and faith organisations. */
export const PRO_TRADES = TRADES.filter((t) => !['Governance', 'Faith-based organisation', 'Other'].includes(t));

// Roles that get asked "What do you do?"
export const ROLES_WITH_TRADES = ['Artisan or technician', 'Professional', 'Business owner', 'Creative', 'NGO or faith worker'];

export const INTERESTS = [
  'Sports',
  'Movies',
  'Music',
  'Food',
  'Fashion',
  'Lifestyle',
  'Faith',
  'Tech',
  'Business',
  'Travel',
  'Nightlife',
  'Entertainment',
  'Fitness',
  'Governance',
  'Volunteering',
  'Other',
];

export const ASK_CATEGORIES = [
  { value: 'item', label: 'An item' },
  { value: 'service', label: 'A service' },
  { value: 'recommendation', label: 'A recommendation' },
  { value: 'bill', label: 'A bill paid' },
  { value: 'ride', label: 'A ride' },
];

export const GIVE_CATEGORIES = [
  { value: 'electronics', label: 'Electronics' },
  { value: 'furniture', label: 'Furniture' },
  { value: 'books', label: 'Books' },
  { value: 'clothes', label: 'Clothes' },
  { value: 'kitchen', label: 'Kitchen' },
  { value: 'kids', label: 'Kids' },
  { value: 'other', label: 'Other' },
];

export const BLOCK_KINDS = [
  { value: 'estate', label: 'Estate' },
  { value: 'campus', label: 'Campus hall' },
  { value: 'association', label: 'Association' },
  { value: 'squad', label: 'Squad' },
  { value: 'workplace', label: 'Workplace' },
  { value: 'other', label: 'Other' },
] as const;

export const REPORT_REASONS = [
  { value: 'asked_for_cash', label: 'Asked for cash or payment' },
  { value: 'scam', label: 'Looks like a scam' },
  { value: 'harassment', label: 'Harassment or abuse' },
  { value: 'unsafe', label: 'Felt unsafe' },
  { value: 'spam', label: 'Spam' },
  { value: 'other', label: 'Something else' },
];

export function categoryLabel(kind: 'ask' | 'give', value: string): string {
  const list = kind === 'ask' ? ASK_CATEGORIES : GIVE_CATEGORIES;
  return list.find((c) => c.value === value)?.label ?? value;
}
