const KEY = 'devic-evals-api-key';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export function createKeyStore(tab: Store, browser: Store) {
  // A tab with its own key stays isolated when another tab changes identity.
  const read = () => tab.getItem(KEY) ?? browser.getItem(KEY) ?? '';
  let current = read();
  return {
    get: () => current,
    remembered: () => Boolean(current && !tab.getItem(KEY)),
    set(value: string, remember = false) {
      if (remember && value) {
        browser.setItem(KEY, value);
        tab.removeItem(KEY);
      } else {
        const privateTab = tab.getItem(KEY) !== null;
        // Logging out of a private tab must not sign it in as a different user.
        if (value || (privateTab && browser.getItem(KEY))) tab.setItem(KEY, value);
        else tab.removeItem(KEY);
        if (!privateTab) browser.removeItem(KEY);
      }
      current = read();
    },
    // Change the key used by requests only when the UI can invalidate its data.
    refresh() {
      const next = read();
      if (next === current) return false;
      current = next;
      return true;
    },
  };
}
