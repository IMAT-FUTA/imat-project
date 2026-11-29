// Real image check for uploads — magic bytes, not the extension.
//
// `file.type` and the filename are supplied by the browser and come from the
// extension, so a renamed script, HTML file or executable would pass a
// `file.type.startsWith("image/")` check. These helpers read the first bytes
// of the file and match them against the real signatures of the image formats
// the site accepts. Every image upload in the app must pass through
// validateImageFile before it leaves the device. Cloudinary also re-checks
// content server-side on /image/upload, but a bad file should never get
// that far.
//
// Stored names: no upload in this app ever sends the original filename (or
// any `public_id`) to Cloudinary, so the stored file already gets Cloudinary's
// own generated id. platformPublicId makes that explicit — every upload sends
// a platform-generated id, so an attacker-chosen filename can never survive
// as the stored name even if an upload preset is ever misconfigured.

export type AllowedImageExt = "jpg" | "png" | "webp" | "gif" | "avif";

const ALL_IMAGE_EXTS: AllowedImageExt[] = ["jpg", "png", "webp", "gif", "avif"];

const EXT_LABEL: Record<AllowedImageExt, string> = {
  jpg: "JPG",
  png: "PNG",
  webp: "WebP",
  gif: "GIF",
  avif: "AVIF",
};

function ascii(bytes: Uint8Array, start: number, length: number): string {
  let out = "";
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[start + i] ?? 0);
  return out;
}

const SIGNATURES: Array<{ ext: AllowedImageExt; test: (b: Uint8Array) => boolean }> = [
  // JPEG: FF D8 FF
  { ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  {
    ext: "png",
    test: (b) =>
      b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 &&
      b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a,
  },
  // GIF: "GIF8" (GIF87a / GIF89a)
  { ext: "gif", test: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38 },
  // WebP: "RIFF" .... "WEBP"
  {
    ext: "webp",
    test: (b) =>
      b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
      b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50,
  },
  // AVIF: .... "ftyp" "avif" | "avis"
  {
    ext: "avif",
    test: (b) =>
      b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70 &&
      (ascii(b, 8, 4) === "avif" || ascii(b, 8, 4) === "avis"),
  },
];

/** Detect the real image format from the file's first bytes, or null. */
export async function detectImageExt(file: Blob): Promise<AllowedImageExt | null> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  for (const { ext, test } of SIGNATURES) {
    if (test(head)) return ext;
  }
  return null;
}

export type ValidateImageOptions = {
  /** Which real formats to accept. Defaults to all five. */
  allowed?: AllowedImageExt[];
  /** Maximum size in bytes. No limit when omitted. */
  maxBytes?: number;
};

/**
 * Check a file is really one of the allowed image formats. Returns the
 * verified extension on success, or a short user-facing reason on failure.
 */
export async function validateImageFile(
  file: File,
  options?: ValidateImageOptions,
): Promise<{ ok: true; ext: AllowedImageExt } | { ok: false; reason: string }> {
  const allowed = options?.allowed ?? ALL_IMAGE_EXTS;
  if (options?.maxBytes && file.size > options.maxBytes) {
    return { ok: false, reason: `That image is over ${Math.round(options.maxBytes / (1024 * 1024))} MB. Choose a smaller one.` };
  }
  const ext = await detectImageExt(file);
  if (!ext || !allowed.includes(ext)) {
    const names = allowed.map((a) => EXT_LABEL[a]).join(", ");
    return { ok: false, reason: `That file is not a real image (${names}). It may just be renamed — choose a genuine image file.` };
  }
  return { ok: true, ext };
}

/** A platform-generated storage name — never the uploader's filename. */
export function platformPublicId(folder: string): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${folder}/${random}`;
}
