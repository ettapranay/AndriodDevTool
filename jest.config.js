module.exports = {
  // The first render of a big screen can be slow when every suite runs in parallel on a busy PC.
  testTimeout: 30000,
  preset: '@react-native/jest-preset',
  // The React Navigation packages are published as ES modules, so Jest has to convert them like it does React Native.
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|@react-navigation|react-native-screens|react-native-safe-area-context)/)',
  ],
};
