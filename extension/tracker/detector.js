// Runs in every frame. Tells the background worker which pages the tab
// visited, when a submit control was used, and when the page then confirms
// the submission. Confirmation is only looked for after a submit.
(() => {
  const { jobContext, isSubmitControl, evidence } = globalThis.BtalalosTracker;
  const send = (message) => chrome.runtime.sendMessage(message).catch(() => undefined);
  let observer;

  function watch() {
    if (observer) return;
    let timer;
    const check = () => {
      timer = undefined;
      const found = evidence(document.body?.innerText ?? "");
      if (!found) return;
      observer.disconnect();
      void send({ type: "confirmed", url: location.href, evidence: found });
    };
    observer = new MutationObserver(() => { timer ??= setTimeout(check, 500); });
    observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    check();
  }

  function submitted() {
    void send({ type: "submit", url: location.href, context: jobContext(document, location.href) });
    watch();
  }

  document.addEventListener("click", (event) => { if (isSubmitControl(event.target)) submitted(); }, true);
  // Search boxes submit forms too: only a submit button or a form with a file upload counts.
  document.addEventListener("submit", (event) => {
    if (isSubmitControl(event.submitter) || event.target.querySelector?.('input[type="file"]')) submitted();
  }, true);

  void send({ type: "page", url: location.href, context: jobContext(document, location.href) }).then((reply) => {
    if (reply?.armed) watch();
  });
})();
