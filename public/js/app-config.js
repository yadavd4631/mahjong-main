(function () {
  // Yahan apna asli Railway URL likhein
  var NATIVE_SERVER_URL = 'https://www.mahjo.app';
  var nativeProtocols = ['capacitor:', 'ionic:', 'http:', 'https:'];

  function trimTrailingSlash(value) {
    return String(value || '').replace(/\/+$/, '');
  }

  function isNativeShell() {
    return window.location.hostname === 'localhost' ||
           window.location.hostname === '127.0.0.1' ||
           nativeProtocols.indexOf(window.location.protocol) !== -1;
  }

  function configuredServerUrl() {
    var override = window.localStorage && window.localStorage.getItem('mahjo-server-url');
    return trimTrailingSlash(override);
  }

  function serverUrl() {
    var configured = configuredServerUrl();
    if (configured) return configured;
    
    if (isNativeShell()) {
       return NATIVE_SERVER_URL;
    }
    return window.location.origin;
  }

  function urlFor(path) {
    var base = serverUrl();
    if (!base) return path;
    return base + (path.charAt(0) === '/' ? path : '/' + path);
  }

  window.MAHJO_CONFIG = {
    isNativeShell: isNativeShell,
    serverUrl: serverUrl,
    urlFor: urlFor
  };
})();
