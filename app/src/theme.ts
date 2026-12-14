import { Platform } from 'react-native';

export const colors = {
  bg: '#F5F6FA',
  surface: '#FFFFFF',
  surfaceAlt: '#F8FAFC',
  text: '#0F172A',
  textMuted: '#64748B',
  textSubtle: '#94A3B8',
  border: '#E5E7EB',
  borderStrong: '#CBD5E1',

  primary: '#4F46E5',
  primaryDark: '#4338CA',
  primarySoft: '#EEF2FF',
  accent: '#7C3AED',

  success: '#059669',
  successSoft: '#ECFDF5',
  danger: '#E11D48',
  dangerSoft: '#FFF1F2',
  warning: '#D97706',
  warningSoft: '#FFFBEB',

  unassigned: '#94A3B8',
  overlay: 'rgba(15, 23, 42, 0.45)',
};

export const gradients = {
  hero: ['#4F46E5', '#7C3AED'] as const,
  unassigned: ['#334155', '#0F172A'] as const,
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 };

export const font = {
  regular: '400' as const,
  medium: '500' as const,
  semibold: '600' as const,
  bold: '700' as const,
  heavy: '800' as const,
  // Tabular figures keep money columns aligned.
  numeric: Platform.select({ web: { fontVariant: ['tabular-nums'] as any }, default: { fontVariant: ['tabular-nums'] as any } }),
};

export const shadow = Platform.select({
  web: { boxShadow: '0 1px 2px rgba(15,23,42,0.04), 0 4px 16px rgba(15,23,42,0.06)' } as object,
  default: {
    shadowColor: '#0F172A',
    shadowOpacity: 0.06,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
});

/** Palette offered when creating buckets / accounts. */
export const swatches = ['#4F46E5', '#7C3AED', '#EC4899', '#F43F5E', '#F59E0B', '#10B981', '#0EA5E9', '#14B8A6', '#64748B'];

export const bucketEmojis = ['💰', '🛟', '🚗', '🏡', '✈️', '🗾', '🎓', '💍', '👶', '🐶', '🎁', '🏖️', '💻', '🩺', '🎸', '🛠️'];

export const budgetEmojis = ['🧾', '💵', '💼', '🛒', '🍜', '☕', '🛍️', '🚌', '⛽', '🎬', '🎁', '💊', '🏠', '💡', '📱', '✈️', '🐶', '👶'];
