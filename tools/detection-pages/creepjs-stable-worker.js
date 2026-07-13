/**
 * CreepJS stable subset — dedicated worker (PR7.3).
 */
self.addEventListener("message", () => {
  try {
    self.postMessage({
      hardwareConcurrency: navigator.hardwareConcurrency,
      deviceMemory: navigator.deviceMemory,
      languages: navigator.languages ? Array.from(navigator.languages) : [],
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
});
