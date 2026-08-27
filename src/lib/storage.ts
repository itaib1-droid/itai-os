import { createClient } from "@supabase/supabase-js";

// Server-only Supabase client. The service_role key bypasses row-level
// security, so this module must never be imported into a client component.
// The bucket is private; files are read through short-lived signed URLs.

const BUCKET = "documents";
const SIGNED_URL_TTL_SECONDS = 60 * 10;

function admin() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Supabase storage is not configured (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY).");
  }
  return createClient(url, key, { auth: { persistSession: false } });
}

/** Strips path separators and exotic characters out of a user-supplied filename. */
function safeName(name: string): string {
  return name.replace(/[^\w.\-]+/g, "_").slice(-120) || "file";
}

export async function uploadFile(
  prefix: string,
  file: File
): Promise<{ storagePath: string; fileName: string }> {
  const storagePath = `${prefix}/${Date.now()}-${safeName(file.name)}`;
  const bytes = Buffer.from(await file.arrayBuffer());

  const { error } = await admin()
    .storage.from(BUCKET)
    .upload(storagePath, bytes, {
      contentType: file.type || "application/octet-stream",
      upsert: true,
    });
  if (error) throw new Error(`Upload failed: ${error.message}`);

  return { storagePath, fileName: file.name };
}

export async function removeFile(storagePath: string): Promise<void> {
  const { error } = await admin().storage.from(BUCKET).remove([storagePath]);
  // A missing object is fine — the end state we want is "not there".
  if (error && !/not found/i.test(error.message)) {
    console.error("Storage remove failed:", error.message);
  }
}

export async function getSignedUrl(storagePath: string): Promise<string | null> {
  const { data, error } = await admin()
    .storage.from(BUCKET)
    .createSignedUrl(storagePath, SIGNED_URL_TTL_SECONDS);
  if (error) {
    console.error("Signed URL failed:", error.message);
    return null;
  }
  return data?.signedUrl ?? null;
}
