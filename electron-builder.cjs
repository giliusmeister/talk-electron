const fs = require('node:fs');
const path = require('node:path');

function parseEnvFile(filePath) {
  if (!fs.existsSync(filePath)) {
    return {};
  }

  return fs.readFileSync(filePath, 'utf8')
    .split(/\r?\n/)
    .reduce((env, line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) {
        return env;
      }

      const separatorIndex = trimmed.indexOf('=');
      if (separatorIndex === -1) {
        return env;
      }

      const key = trimmed.slice(0, separatorIndex).trim();
      const value = trimmed.slice(separatorIndex + 1).trim().replace(/^"|"$/g, '');
      env[key] = value;
      return env;
    }, {});
}

const localEnv = parseEnvFile(path.join(__dirname, '.env'));
const configEnv = { ...localEnv, ...process.env };
const extraResources = fs.existsSync(path.join(__dirname, '.env'))
  ? [
      {
        from: '.env',
        to: '.env'
      }
    ]
  : [];

const productName = configEnv.PRODUCT_NAME || configEnv.APP_NAME || 'Web Wrapper';
const artifactName = configEnv.ARTIFACT_NAME || productName.replace(/\s+/g, '_');
const shortcutName = configEnv.SHORTCUT_NAME || productName;
const appId = configEnv.APP_ID || 'com.example.webwrapper';

module.exports = {
  appId,
  productName,
  directories: {
    output: 'dist'
  },
  files: [
    'src/**',
    'package.json'
  ],
  extraResources,
  win: {
    target: [
      'nsis',
      'portable'
    ]
  },
  nsis: {
    artifactName: `${artifactName}-\${version}-\${arch}-Setup.\${ext}`,
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName
  },
  portable: {
    artifactName: `${artifactName}-\${version}-\${arch}-Portable.\${ext}`
  }
};
