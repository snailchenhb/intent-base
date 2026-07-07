// Companion dedicated worker for hardware-deep-probe.html (F-015).
// Served from the same origin as the probe page (http://127.0.0.1 or file://).

function collectHardware(scope) {
  const perf = scope.performance;
  const mem =
    perf && "memory" in perf
      ? {
          jsHeapSizeLimit: perf.memory.jsHeapSizeLimit,
          totalJSHeapSize: perf.memory.totalJSHeapSize,
          usedJSHeapSize: perf.memory.usedJSHeapSize,
        }
      : null;
  self.postMessage({
    hardwareConcurrency: scope.navigator.hardwareConcurrency,
    deviceMemory: scope.navigator.deviceMemory,
    maxTouchPoints: scope.navigator.maxTouchPoints,
    performanceMemory: mem,
  });
}

collectHardware(self);
