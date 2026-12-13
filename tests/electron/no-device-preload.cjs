// Stop the production renderer from opening a real MTP device during the smoke test.
const koffi = require('koffi');
globalThis.__openmtpTestDeviceDisabled = true;
koffi.proto = () => ({});
koffi.pointer = (value) => value;
koffi.register = (callback) => callback;
koffi.unregister = () => {};
koffi.load = () => ({
  func() {
    return {
      async(...args) {
        const finish = args.pop();
        const callback = args.find((arg) => typeof arg === 'function');
        if (callback)
          callback(
            JSON.stringify({
              error: 'No test device',
              errorType: 'device',
              data: null,
            })
          );
        finish(null);
      },
    };
  },
});
