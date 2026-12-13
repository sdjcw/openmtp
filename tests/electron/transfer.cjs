const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { app } = require('electron');

require('@babel/register')({ extensions: ['.js', '.jsx'] });

async function run() {
  await app.whenReady();
  require('@electron/remote/main').initialize();
  const root = process.env.HOME;
  const device = path.join(root, 'device');
  const local = path.join(root, 'local');
  fs.mkdirSync(device);
  fs.mkdirSync(local);

  // Replace the native MTP library at the FFI boundary. The real Kalam wrapper,
  // data source, repository and controller still process arguments and callbacks.
  const koffi = require('koffi');
  koffi.proto = () => ({});
  koffi.pointer = (value) => value;
  koffi.register = (callback) => callback;
  koffi.unregister = () => {};
  koffi.load = () => ({
    func(signature) {
      return {
        async(json, preprocess, progress, done, finish) {
          const args = JSON.parse(json);
          const upload = signature.includes('UploadFiles');
          assert.equal(args.storageId, 42);
          try {
            for (const source of args.sources) {
              const from = upload ? source : path.join(device, source);
              const to = path.join(
                upload ? device : args.destination,
                path.basename(source)
              );
              const content = fs.readFileSync(from);
              if (args.preprocessFiles)
                preprocess(
                  JSON.stringify({
                    data: {
                      fullPath: source,
                      name: path.basename(source),
                      size: content.length,
                    },
                  })
                );
              fs.copyFileSync(from, to);
              progress(
                JSON.stringify({
                  data: {
                    fullPath: source,
                    elapsedTime: 1000,
                    speed: 1,
                    totalFiles: args.sources.length,
                    filesSent: 1,
                    filesSentProgress: 100,
                    activeFileSize: {
                      total: content.length,
                      sent: content.length,
                      progress: 100,
                    },
                    bulkFileSize: {
                      total: content.length,
                      sent: content.length,
                      progress: 100,
                    },
                  },
                })
              );
            }
            done(JSON.stringify({ error: '', errorType: '', data: true }));
          } catch (error) {
            progress(
              JSON.stringify({ error: error.code, errorType: 'io', data: null })
            );
          }
          finish(null);
        },
      };
    },
  });

  const controller =
    require('../../app/data/file-explorer/controllers/FileExplorerController').default;
  const { DEVICE_TYPE, FILE_TRANSFER_DIRECTION } = require('../../app/enums');
  const source = path.join(local, 'test file.txt');
  const content = 'OpenMTP transfer test\n';
  fs.writeFileSync(source, content);

  async function transfer(direction, fileList, destination) {
    const events = [];
    const result = await controller.transferFiles({
      deviceType: DEVICE_TYPE.mtp,
      direction,
      destination,
      fileList,
      storageId: 42,
      onPreprocess: (value) => events.push(['preprocess', value]),
      onProgress: (value) => events.push(['progress', value]),
      onError: (value) => events.push(['error', value]),
      onCompleted: () => events.push(['completed']),
    });
    return { result, events };
  }

  const upload = await transfer(FILE_TRANSFER_DIRECTION.upload, [source], '/');
  assert.equal(
    fs.readFileSync(path.join(device, 'test file.txt'), 'utf8'),
    content
  );
  assert.equal(upload.result.data, true);
  assert.equal(upload.events[0][0], 'preprocess');
  assert.equal(
    upload.events.find(([name]) => name === 'progress')[1].activeFileProgress,
    100
  );
  assert.equal(
    upload.events.find(([name]) => name === 'progress')[1].direction,
    FILE_TRANSFER_DIRECTION.upload
  );
  assert.equal(upload.events.at(-1)[0], 'completed');

  fs.unlinkSync(source);
  const download = await transfer(
    FILE_TRANSFER_DIRECTION.download,
    ['test file.txt'],
    local
  );
  assert.equal(fs.readFileSync(source, 'utf8'), content);
  assert.equal(download.result.data, true);
  assert.equal(download.events[0][0], 'preprocess');
  assert.equal(
    download.events.find(([name]) => name === 'progress')[1].direction,
    FILE_TRANSFER_DIRECTION.download
  );
  assert.equal(download.events.at(-1)[0], 'completed');

  const missing = await transfer(
    FILE_TRANSFER_DIRECTION.download,
    ['missing.txt'],
    local
  );
  assert.equal(missing.result.error, 'ENOENT');
  assert.equal(missing.events[0][0], 'error');
  assert.ok(!missing.events.some(([name]) => name === 'completed'));
  const empty = await transfer(FILE_TRANSFER_DIRECTION.upload, [], '/');
  assert.match(empty.events[0][1].error, /No files selected/);
  assert.ok(!empty.events.some(([name]) => name === 'completed'));
  console.log(
    'Upload, download, progress and transfer errors pass with a simulated MTP device'
  );
}

const timeout = setTimeout(() => {
  console.error('Transfer test timed out');
  app.exit(1);
}, 30000);
run()
  .then(() => {
    clearTimeout(timeout);
    app.exit(0);
  })
  .catch((error) => {
    console.error(error);
    app.exit(1);
  });
