// Shared browser → Cloudinary unsigned image upload.
// The news composer has its own XHR uploader (with progress) and the
// evidence manager has its own fetch uploader; this small fetch-based one
// is for the shared Markdown editor and the news edit form, so they don't
// each re-implement the same upload.
export async function uploadImageToCloudinary(
  file: File,
  preset: string | undefined,
): Promise<string> {
  const cloudName = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  if (!cloudName || !preset) {
    throw new Error("Cloudinary upload settings are missing.");
  }

  const formData = new FormData();
  formData.append("file", file);
  formData.append("upload_preset", preset);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${cloudName}/image/upload`, {
    method: "POST",
    body: formData,
  });

  if (!response.ok) {
    throw new Error("Image upload failed.");
  }

  const data = (await response.json()) as { secure_url?: string };
  if (!data.secure_url) {
    throw new Error("Upload succeeded but image URL is missing.");
  }

  return data.secure_url;
}
