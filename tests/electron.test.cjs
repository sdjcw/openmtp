const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

function createProfile() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'openmtp-test-'));
  try {
    const appData =
      process.platform === 'darwin'
        ? path.join(
            profile,
            'Library',
            'Application Support',
            'io.ganeshrvel.openmtp'
          )
        : path.join(profile, 'io.ganeshrvel.openmtp');
    fs.mkdirSync(path.join(appData, 'logs'), { recursive: true });
    fs.writeFileSync(
      path.join(appData, 'settings.json'),
      JSON.stringify({
        mtpMode: 'kalam',
        enableAutoUpdateCheck: false,
        enableBackgroundAutoUpdate: false,
        filesPreprocessingBeforeTransfer: { upload: true, download: true },
      })
    );
    fs.writeFileSync(path.join(appData, 'identifier.json'), '{}');
    fs.mkdirSync(path.join(profile, 'electron-user-data'));
    for (const name of [
      'selection-a.txt',
      'selection-b.txt',
      'selection-c.txt',
    ]) {
      fs.writeFileSync(path.join(profile, name), 'test');
    }
    return profile;
  } catch (error) {
    fs.rmSync(profile, { recursive: true, force: true });
    throw error;
  }
}

function testEnv(profile, nodeEnv) {
  return {
    ...process.env,
    HOME: profile,
    APPDATA: profile,
    XDG_CONFIG_HOME: profile,
    NODE_ENV: nodeEnv,
    ELECTRON_RUN_AS_NODE: '',
  };
}

function runElectron(script, nodeEnv = 'test') {
  const profile = createProfile();
  try {
    const result = spawnSync(
      require('electron'),
      [path.join(__dirname, 'electron', script)],
      {
        encoding: 'utf8',
        timeout: 40000,
        killSignal: 'SIGKILL',
        maxBuffer: 1024 * 1024,
        env: testEnv(profile, nodeEnv),
      }
    );
    if (result.error) throw result.error;
    assert.equal(
      result.status,
      0,
      `Electron tests failed (signal: ${result.signal}):\n${result.stdout}\n${result.stderr}`
    );
    process.stdout.write(result.stdout);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

test('Electron core integration', { timeout: 45000 }, () =>
  runElectron('runner.cjs')
);
test('Production application startup', { timeout: 45000 }, async () => {
  const profile = createProfile();
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(
        require('electron'),
        [path.join(__dirname, 'electron/startup.cjs')],
        {
          env: testEnv(profile, 'production'),
          detached: true,
        }
      );
      let output = '';
      let succeeded = false;
      const kill = () => {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch (error) {
          if (error.code !== 'ESRCH') throw error;
        }
      };
      const timer = setTimeout(() => {
        kill();
        reject(new Error(`Startup timed out:\n${output}`));
      }, 35000);
      child.stdout.on('data', (chunk) => {
        output += chunk;
        if (
          output.includes('Production app starts and renders its main window')
        ) {
          succeeded = true;
          kill();
        }
      });
      child.stderr.on('data', (chunk) => {
        output += chunk;
      });
      child.on('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        if (succeeded) {
          process.stdout.write(output);
          resolve();
        } else
          reject(new Error(`Startup failed (${code}, ${signal}):\n${output}`));
      });
    });
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
test('File transfers through the Kalam stack', { timeout: 45000 }, () =>
  runElectron('transfer.cjs')
);
