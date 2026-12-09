import { Haptics, ImpactStyle } from '@capacitor/haptics';

export async function triggerHaptic(kind: 'light' | 'medium' | 'heavy' = 'light', enabled = true): Promise<void> {
  if (!enabled) return;
  try {
    const style =
      kind === 'heavy'
        ? ImpactStyle.Heavy
        : kind === 'medium'
          ? ImpactStyle.Medium
          : ImpactStyle.Light;
    await Haptics.impact({ style });
  } catch {
    // Fallback for web browser preview
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(kind === 'light' ? 8 : kind === 'medium' ? 15 : 22);
    }
  }
}
