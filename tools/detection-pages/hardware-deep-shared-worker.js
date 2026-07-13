// Shared worker for hardware-deep-probe.html (F-015 PR3).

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
  return {
    hardwareConcurrency: scope.navigator.hardwareConcurrency,
    deviceMemory: scope.navigator.deviceMemory,
    maxTouchPoints: scope.navigator.maxTouchPoints,
    performanceMemory: mem,
  };
}

self.onconnect = (event) => {
  const port = event.ports[0];
  port.postMessage(collectHardware(self));
};
