import { publisherEndpoint } from "@tscode/shared/mobile-spaces/endpoint";
import { create } from "zustand";

/** Every switch between Off, Follow and Edit, and every round of editing, runs alone. */
export const SPACES_LOCK = "t3code:custom:space-publisher:v1";

/** The address the saved token is for. Null without a token, and until it has been read. */
export const useSavedToken = create<{ readonly endpoint: string | null }>(() => ({
  endpoint: null,
}));

/** Publishing went away. It kept these beside the token, which stays. */
export function forgetPublishing() {
  for (const key of ["", "-superpins", "-groups"]) {
    window.localStorage.removeItem(`t3code:custom:space-publisher${key}:v1`);
  }
}

interface Profile {
  readonly endpoint: string;
  readonly key: CryptoKey;
  readonly iv: Uint8Array<ArrayBuffer>;
  readonly encrypted: ArrayBuffer;
}

const store = "publisher";

async function profile(value?: Profile | null) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("t3code:custom:space-publisher", 1);
    open.onupgradeneeded = () => open.result.createObjectStore(store);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<Profile | undefined>((resolve, reject) => {
      const tx = db.transaction(store, value === undefined ? "readonly" : "readwrite");
      const records = tx.objectStore(store);
      const read = value === undefined ? records.get(store) : undefined;
      if (value === null) records.delete(store);
      else if (value) records.put(value, store);
      tx.oncomplete = () => resolve(read?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

// The desktop bridge has no general keychain API. Keep the non-exportable key in
// this profile and bind the ciphertext to the destination selected at opt-in.
export async function savePublisherProfile(endpoint: string, token: string) {
  const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoder = new TextEncoder();
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: encoder.encode(endpoint) },
    key,
    encoder.encode(token),
  );
  await profile({ endpoint, key, iv, encrypted });
  useSavedToken.setState({ endpoint });
}

export async function readPublisherProfile() {
  const saved = await profile();
  useSavedToken.setState({ endpoint: saved?.endpoint ?? null });
  if (!saved || !publisherEndpoint(saved.endpoint)) return null;
  const { key, iv, endpoint, encrypted } = saved;
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(endpoint) },
    key,
    encrypted,
  );
  return { endpoint, token: new TextDecoder().decode(bytes) };
}

export async function forgetPublisherProfile() {
  await profile(null);
  useSavedToken.setState({ endpoint: null });
}
