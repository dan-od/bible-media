// Metro config. The only customisation: the bundled Bible database
// (assets/bible.db, built by scripts/build-bible-db.mjs) must be treated as a
// static asset so `require('../assets/bible.db')` resolves and ships in the
// binary. Everything else is Expo's default.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

if (!config.resolver.assetExts.includes('db')) {
  config.resolver.assetExts.push('db');
}

module.exports = config;
