import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.shakercalc.fx991es',
  appName: 'ShakerCalc',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#1e2126',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
    },
  },
};

export default config;
