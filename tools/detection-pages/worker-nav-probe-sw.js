// Companion service worker for worker-webgl-probe.html (F-008c verification).
// A service worker runs in its own renderer process with no WebView, so its
// navigator fields exercise the F-008c hook in web_service_worker_fetch_context_impl.
// It reports its own navigator identity back over a MessageChannel port on demand.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

function collectNavigator(scope) {
  return {
    userAgent: scope.navigator.userAgent,
    platform: scope.navigator.platform,
    uaDataPlatform:
      scope.navigator.userAgentData && scope.navigator.userAgentData.platform,
    hardwareConcurrency: scope.navigator.hardwareConcurrency,
    deviceMemory: scope.navigator.deviceMemory,
    languages: (scope.navigator.languages || []).join(","),
  };
}

self.addEventListener("message", (event) => {
  const port = event.ports && event.ports[0];
  if (port) {
    port.postMessage({ nav: collectNavigator(self) });
  }
});
