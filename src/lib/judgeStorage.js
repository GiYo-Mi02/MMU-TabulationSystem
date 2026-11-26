// A separate record per judge prevents shared-station drafts from mixing.
const databaseName = "mmu-tabulation-recovery-v1";
let database;
function open() {
  if (!globalThis.indexedDB)
    return Promise.reject(
      new Error(
        "This browser cannot persist recovery data. Keep this page open and contact event staff.",
      ),
    );
  if (!database)
    database = new Promise((resolve, reject) => {
      const req = indexedDB.open(databaseName, 1);
      req.onupgradeneeded = () => req.result.createObjectStore("judges");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        database = null;
        reject(req.error);
      };
    });
  return database;
}
export async function readRecovery(token) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("judges", "readonly");
    const req = tx.objectStore("judges").get(token);
    req.onsuccess = () =>
      resolve(req.result || { drafts: {}, pending: {}, receipts: {} });
    req.onerror = () => reject(req.error);
  });
}
export async function writeRecovery(token, record, expectedRevision) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("judges", "readwrite"),
      store = tx.objectStore("judges");
    let failure, nextRevision;
    const get = store.get(token);
    get.onsuccess = () => {
      const current = get.result?.storage_revision || 0;
      if (expectedRevision !== undefined && current !== expectedRevision) {
        failure = new Error(
          "Another tab changed this judge's recovery data. Export this page's pending input, then reload before continuing.",
        );
        tx.abort();
        return;
      }
      nextRevision = current + 1;
      store.put({ ...record, storage_revision: nextRevision }, token);
    };
    tx.oncomplete = () => resolve(nextRevision);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () =>
      reject(
        failure ||
          tx.error ||
          new Error("Device storage write was interrupted."),
      );
  });
}
export function exportRecovery(record) {
  const url = URL.createObjectURL(
    new Blob(
      [
        JSON.stringify(
          { format: 1, exported_at: new Date().toISOString(), ...record },
          null,
          2,
        ),
      ],
      { type: "application/json" },
    ),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `tabulation-pending-${Date.now()}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
