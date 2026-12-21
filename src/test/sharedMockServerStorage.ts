import { WEB_SESSION_KEY } from "../api/webSession";
import { MemoryStorage } from "./memoryStorage";

/**
 * Different browsers share the mock server's records, not their WEB_GLOBAL
 * session. Multiple tabs of one browser must instead receive the same storage.
 * This keeps concurrent actors realistic without weakening session-family checks.
 */
export function sharedMockServerStorage(server: Storage): Storage {
  const account = new MemoryStorage();
  const keys = () => [...Array.from({ length: server.length }, (_, i) => server.key(i))
    .filter((key): key is string => key !== null && key !== WEB_SESSION_KEY), ...account.keys()];
  const storageFor = (key: string) => key === WEB_SESSION_KEY ? account : server;
  return {
    get length() { return keys().length; },
    getItem: key => storageFor(key).getItem(key),
    setItem: (key, value) => storageFor(key).setItem(key, value),
    removeItem: key => storageFor(key).removeItem(key),
    key: index => keys()[index] ?? null,
    clear: () => { for (const key of keys()) storageFor(key).removeItem(key); },
  };
}
