const DB_NAME = "imat-report-upload-db";
const STORE_NAME = "report-upload-queue";
const DB_VERSION = 1;
const SYNC_TAG = "imat-report-upload-sync";
const DEFAULT_PUSH_ICON = "/images/logo.png";

function openQueueDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id" });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function getAllQueuedUploads() {
  const db = await openQueueDb();

  const items = await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const request = tx.objectStore(STORE_NAME).getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });

  db.close();
  return items;
}

async function deleteQueuedUpload(id) {
  const db = await openQueueDb();

  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).delete(id);

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

  db.close();
}

async function notifyClients(message) {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    client.postMessage(message);
  }
}

async function focusOrOpenWindow(href) {
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  for (const client of clients) {
    if ("focus" in client) {
      await client.focus();
    }
    if (href && "navigate" in client) {
      try {
        await client.navigate(href);
      } catch {
        // Ignore navigation failures and fall back to openWindow.
      }
    }
    return true;
  }

  if (href && self.clients.openWindow) {
    await self.clients.openWindow(href);
  }

  return false;
}

// Real image check by magic bytes, not the extension or the stored MIME
// type — either can be faked by renaming a file. The page already checks at
// pick time, but the queued blob is re-checked here before it leaves the
// device, because the queue is the actual uploader on the offline path.
// Accepts only the formats the public report form accepts: JPG, PNG, WebP.
async function isRealReportImage(blob) {
  const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  const isPng =
    head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
    head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a;
  const isWebp =
    head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
    head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50;
  return isJpeg || isPng || isWebp;
}

function platformPublicId(folder) {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${folder}/${random}`;
}

async function uploadPhotosToCloudinary(item) {
  if (!item.photos || item.photos.length === 0) return [];

  const { cloudinaryCloudName, cloudinaryUploadPreset } = item.config || {};
  if (!cloudinaryCloudName || !cloudinaryUploadPreset) {
    throw new Error("Missing Cloudinary config for queued upload.");
  }

  const uploadedUrls = [];

  for (const photo of item.photos) {
    // A photo that is not really an image is skipped, not uploaded — the
    // report itself still goes through with the valid photos.
    if (!(await isRealReportImage(photo.blob))) continue;

    const formData = new FormData();
    formData.append("file", photo.blob, photo.name || "queued-image");
    formData.append("upload_preset", cloudinaryUploadPreset);
    // Stored under a platform-generated name, never the uploader's filename.
    formData.append("public_id", platformPublicId("imat/reports"));

    const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudinaryCloudName}/image/upload`, {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      const payload = await response.text().catch(() => "");
      throw new Error(`Cloudinary upload failed: ${payload || response.statusText}`);
    }

    const data = await response.json();
    uploadedUrls.push(data.secure_url);
  }

  return uploadedUrls;
}

async function postDefectToApi(item, photos) {
  const token = item?.verification?.turnstileToken || "";
  const honeypot = item?.verification?.honeypot || "";

  if (!token) {
    throw new Error("Turnstile verification is required before uploading queued report.");
  }

  const response = await fetch("/api/public-report", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      ...item.payload,
      turnstileToken: token,
      honeypot,
      photos,
    }),
  });

  if (!response.ok) {
    if (response.status === 403) {
      throw new Error("Turnstile verification expired. Please complete verification again.");
    }

    const payload = await response.text().catch(() => "");
    throw new Error(`Public report API failed: ${payload || response.statusText}`);
  }
}

async function processQueue() {
  const items = await getAllQueuedUploads();
  if (!items.length) return;

  for (const item of items) {
    try {
      const token = item?.verification?.turnstileToken || "";
      if (!token) {
        await notifyClients({ type: "REPORT_UPLOAD_SYNC_NEEDS_VERIFICATION" });
        continue;
      }

      const photos = await uploadPhotosToCloudinary(item);
      await postDefectToApi(item, photos);
      await deleteQueuedUpload(item.id);
      await notifyClients({ type: "REPORT_UPLOAD_SYNC_SUCCESS" });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Queued report upload failed";
      if (/Turnstile verification/i.test(message)) {
        await notifyClients({ type: "REPORT_UPLOAD_SYNC_NEEDS_VERIFICATION" });
      } else {
        await notifyClients({ type: "REPORT_UPLOAD_SYNC_PENDING" });
      }
    }
  }
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("sync", (event) => {
  if (event.tag === SYNC_TAG) {
    event.waitUntil(processQueue());
  }
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "PROCESS_UPLOAD_QUEUE") {
    event.waitUntil(processQueue());
  }
});

self.addEventListener("push", (event) => {
  event.waitUntil(
    (async () => {
      if (!event.data) {
        return;
      }

      let payload = {};
      try {
        payload = event.data.json();
      } catch {
        payload = { body: event.data.text() };
      }

      const title = payload.title || "News update";
      const href = payload.href || "/newsroom";
      const body = payload.body || "";
      const announcementId = payload.announcementId || "news-update";
      // Defect/approval pushes carry their own tag (e.g. defect-DEF-XXXX)
      // so a status update replaces the previous one for that defect
      // instead of replacing a news notification.
      const tag = payload.tag || `news-${announcementId}`;

      await self.registration.showNotification(title, {
        body,
        icon: DEFAULT_PUSH_ICON,
        badge: DEFAULT_PUSH_ICON,
        tag,
        data: {
          href,
          announcementId,
          visibility: payload.visibility || "public",
        },
      });
    })()
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const href = event.notification?.data?.href || "/newsroom";
  event.waitUntil(focusOrOpenWindow(href));
});
