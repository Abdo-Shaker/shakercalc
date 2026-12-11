import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.shakercalc.fx991es',
  appName: 'ShakerCalc',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#121316',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: true,
    },
  },
};

export default config;
