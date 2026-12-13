const assert = require('node:assert/strict');
const { app, session } = require('electron');
const path = require('node:path');

app.setPath('userData', path.join(process.env.HOME, 'electron-user-data'));

const timeout = setTimeout(() => {
  console.error('Application startup timed out');
  app.exit(1);
}, 30000);

app.on('web-contents-created', (_, contents) => {
  contents.on('render-process-gone', (_, details) => {
    console.error('Renderer exited:', details.reason);
    app.exit(1);
  });
  contents.on('did-fail-load', (_, code, description, url, mainFrame) => {
    if (mainFrame) {
      console.error(`Failed to load ${url}: ${code} ${description}`);
      app.exit(1);
    }
  });
});

app.on('browser-window-created', (_, window) => {
  console.log('Application window created');
  window.webContents.once('did-finish-load', async () => {
    try {
      const deadline = Date.now() + 10000;
      let state;
      do {
        state = await window.webContents.executeJavaScript(`({
          url: location.href,
          title: document.title,
          text: document.querySelector('#root')?.innerText || '',
          children: document.querySelector('#root')?.children.length || 0,
          localPane: !!document.querySelector('#file-explorer-body-wrapper-local'),
          mtpPane: !!document.querySelector('#file-explorer-body-wrapper-mtp'),
          deviceDisabled: globalThis.__openmtpTestDeviceDisabled === true
        })`);
        if (state.localPane && state.mtpPane) break;
        await new Promise((resolve) => setTimeout(resolve, 100));
      } while (Date.now() < deadline);
      assert.match(state.url, /app\.html/);
      assert.match(state.title, /OpenMTP/);
      assert.equal(
        state.deviceDisabled,
        true,
        'Test device isolation preload did not run'
      );
      assert.ok(
        state.children && state.text,
        `Application UI did not render: ${JSON.stringify(state)}`
      );
      assert.ok(
        state.localPane && state.mtpPane,
        `File explorer panes did not render: ${JSON.stringify(state)}`
      );
      assert.doesNotMatch(state.text, /Whoops!/);
      console.log('Production app starts and renders its main window');
      clearTimeout(timeout);
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});

app.whenReady().then(() => {
  console.log('Electron ready');
  session.defaultSession.registerPreloadScript({
    type: 'frame',
    filePath: path.join(__dirname, 'no-device-preload.cjs'),
  });
  session.defaultSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*'] },
    (_, callback) => callback({ cancel: true })
  );
});

require(path.resolve(__dirname, '../../app/main.prod.js'));
