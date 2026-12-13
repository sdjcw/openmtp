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
      assert.equal(window.isMaximized(), false, 'Window starts unmaximized');
      assert.equal(
        window.isFullScreen(),
        false,
        'Window starts outside full screen'
      );
      const viewButtonsAtRight = await window.webContents.executeJavaScript(`
        Array.from(document.querySelectorAll('button[aria-label^="Switch to "]'))
          .filter(button => / view$/.test(button.getAttribute('aria-label')))
          .map(button => {
            const toolbar = button.closest('header');
            return toolbar && toolbar.getBoundingClientRect().right - button.getBoundingClientRect().right < 2;
          })
      `);
      assert.deepEqual(viewButtonsAtRight, [true, true]);
      const selectionResult = await window.webContents
        .executeJavaScript(`(async () => {
        const pane = document.querySelector('#file-explorer-body-wrapper-local');
        const paths = ['selection-a.txt', 'selection-b.txt', 'selection-c.txt'];
        const find = name => Array.from(pane.querySelectorAll('[data-selection-path]'))
          .find(node => node.getAttribute('data-selection-path').endsWith('/' + name));
        for (let i = 0; i < 100 && !paths.every(find); i++) {
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        if (!paths.every(find)) throw new Error('Selection fixtures did not appear');
        const selected = () => paths.filter(name => {
          const node = find(name);
          return node.getAttribute('aria-checked') === 'true' || !!node.querySelector('input:checked');
        });
        const click = (node, shiftKey = false) => {
          const target = node.querySelector('input') || node;
          target.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0, shiftKey }));
        };
        const tick = () => new Promise(resolve => setTimeout(resolve, 100));
        click(find(paths[0]));
        await tick();
        click(find(paths[2]), true);
        await tick();
        const range = selected();
        pane.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
        await tick();
        const cleared = selected();
        const bounds = pane.getBoundingClientRect();
        const target = find(paths[0]).getBoundingClientRect();
        pane.dispatchEvent(new MouseEvent('mousedown', {
          bubbles: true, button: 0, clientX: bounds.left + 2, clientY: bounds.bottom - 2
        }));
        window.dispatchEvent(new MouseEvent('mousemove', {
          bubbles: true, clientX: (target.left + target.right) / 2,
          clientY: (target.top + target.bottom) / 2
        }));
        await tick();
        const dragged = selected();
        window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
        await tick();
        pane.dispatchEvent(new MouseEvent('click', { bubbles: true, button: 0 }));
        await tick();
        const search = pane.parentElement.querySelector('input[aria-label="Search current folder"]');
        const setSearch = async value => {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(search, value);
          search.dispatchEvent(new Event('input', { bubbles: true }));
          await tick();
        };
        await setSearch('selection-a');
        click(find(paths[0]));
        await tick();
        await setSearch('selection-b');
        click(find(paths[1]));
        await tick();
        await setSearch('selection-c');
        const header = pane.querySelector('thead input[type="checkbox"]');
        const headerInitiallyChecked = header.checked;
        header.click();
        await tick();
        await setSearch('selection');
        const afterSearch = selected();
        await setSearch('selection-b');
        pane.querySelector('thead input[type="checkbox"]').click();
        await tick();
        await setSearch('selection');
        const afterDeselectVisible = selected();
        return { range, cleared, dragged, headerInitiallyChecked, afterSearch, afterDeselectVisible };
      })()`);
      assert.deepEqual(selectionResult.range, [
        'selection-a.txt',
        'selection-b.txt',
        'selection-c.txt',
      ]);
      assert.deepEqual(selectionResult.cleared, []);
      assert.ok(selectionResult.dragged.includes('selection-a.txt'));
      assert.equal(selectionResult.headerInitiallyChecked, false);
      assert.deepEqual(selectionResult.afterSearch, [
        'selection-a.txt',
        'selection-b.txt',
        'selection-c.txt',
      ]);
      assert.deepEqual(selectionResult.afterDeselectVisible, [
        'selection-a.txt',
        'selection-c.txt',
      ]);
      console.log(
        'Drag selection, Shift selection and clicking empty space work'
      );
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
