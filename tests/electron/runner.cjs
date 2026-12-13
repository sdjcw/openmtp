const assert = require('node:assert/strict');
const { once } = require('node:events');
const { app, BrowserWindow, ipcMain } = require('electron');

require('@babel/register')({ extensions: ['.js', '.jsx'] });

const timeout = setTimeout(() => {
  console.error('Electron integration tests timed out');
  app.exit(1);
}, 30000);

async function run() {
  await app.whenReady();

  const remote = require('@electron/remote/main');
  remote.initialize();
  const { PATHS } = require('../../app/constants/paths');
  const windows = require('../../app/helpers/createWindows');
  const { IpcEvents } = require('../../app/services/ipc-events/IpcEventType');
  const IpcEventService =
    require('../../app/services/ipc-events/IpcEventHandler').default;

  // The window helpers use this URL; a local page keeps tests offline and avoids
  // depending on generated renderer bundles or the user's application profile.
  PATHS.loadUrlPath = 'data:text/html,<title>OpenMTP test</title>';

  assert.ok(require('usb-detection'));
  assert.ok(require('node-mac-permissions'));
  assert.ok(require('koffi'));
  console.log('Native modules load in Electron');

  const errorWindow = windows.nonBootableDeviceWindow();
  await once(errorWindow.webContents, 'did-finish-load');
  assert.match(errorWindow.webContents.getURL(), /^data:text\/html/);
  assert.ok(
    await errorWindow.webContents.executeJavaScript(
      'document.body.innerText.length > 0'
    )
  );
  errorWindow.destroy();
  console.log('Fallback window renders');

  const sender = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false },
  });
  remote.enable(sender.webContents);
  await sender.loadURL('data:text/html,<title>Sender</title>');
  const remoteResult = await sender.webContents.executeJavaScript(
    `(() => { try { return { id: require(${JSON.stringify(
      require.resolve('@electron/remote')
    )}).getCurrentWindow().id }; } catch (error) { return { error: error.stack }; } })()`
  );
  assert.equal(remoteResult.error, undefined, remoteResult.error);
  assert.equal(remoteResult.id, sender.id);
  console.log('Remote bridge connects the renderer to its window');

  IpcEventService.shared.start();
  const created = once(app, 'browser-window-created');
  await sender.webContents.executeJavaScript(
    `require('electron').ipcRenderer.send(${JSON.stringify(
      IpcEvents.OPEN_FAQS_WINDOW
    )})`
  );
  const [, faqWindow] = await created;
  await once(faqWindow.webContents, 'did-finish-load');
  assert.equal(faqWindow.webContents.getURL().split('#')[1], 'faqsPage');
  assert.equal(windows.faqsWindow(false, false).id, faqWindow.id);
  assert.equal(BrowserWindow.getAllWindows().length, 2);
  console.log('Renderer IPC opens and reuses the FAQ window');

  const payload = { active: false, message: 'transfer stopped' };
  const reply = new Promise((resolve) => {
    ipcMain.once('test.report-received', (_, value) => resolve(value));
  });
  const reportWindow = windows.reportBugsWindow(false, false);
  assert.ok(reportWindow);
  await once(reportWindow.webContents, 'did-finish-load');
  await reportWindow.webContents.executeJavaScript(`
    require('electron').ipcRenderer.once(${JSON.stringify(
      IpcEvents.REPORT_BUGS_DISPOSE_MTP_REPLY_FROM_MAIN
    )}, (_, value) => {
      require('electron').ipcRenderer.send('test.report-received', value);
    });
    undefined;
  `);
  await sender.webContents.executeJavaScript(
    `require('electron').ipcRenderer.send(${JSON.stringify(
      IpcEvents.REPORT_BUGS_DISPOSE_MTP_REPLY
    )}, ${JSON.stringify(payload)})`
  );
  assert.deepEqual(await reply, payload);
  console.log('IPC forwards the transfer status to the report window');

  BrowserWindow.getAllWindows().forEach((window) => window.destroy());
}

app.on('window-all-closed', () => {});
run()
  .then(() => {
    clearTimeout(timeout);
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    clearTimeout(timeout);
    app.exit(1);
  });
