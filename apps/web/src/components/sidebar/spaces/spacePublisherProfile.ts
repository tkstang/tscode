import { publisherEndpoint } from "./spacePublisher.logic";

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
}

export async function readPublisherProfile() {
  const saved = await profile();
  if (!saved || !publisherEndpoint(saved.endpoint)) return null;
  const { key, iv, endpoint, encrypted } = saved;
  const bytes = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(endpoint) },
    key,
    encrypted,
  );
  return { endpoint, token: new TextDecoder().decode(bytes) };
}

export function forgetPublisherProfile() {
  return profile(null);
}
