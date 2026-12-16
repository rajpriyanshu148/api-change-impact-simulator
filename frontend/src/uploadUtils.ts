export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024; // 2 MiB

const ALLOWED_EXTENSIONS = new Set([".json", ".yaml", ".yml"]);

function getExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot).toLowerCase() : "";
}

export function validateUploadedSpecFile(
  filename: string,
  sizeBytes: number,
  content: string
): { valid: boolean; error?: string } {
  const ext = getExtension(filename);
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      error: `Unsupported file type for "${filename}". Please upload a .json, .yaml, or .yml OpenAPI file.`,
    };
  }
  if (sizeBytes > MAX_UPLOAD_BYTES) {
    return {
      valid: false,
      error: `File "${filename}" exceeds the 2 MB maximum upload limit.`,
    };
  }
  const trimmed = content.trim();
  if (!trimmed) {
    return {
      valid: false,
      error: `Uploaded file "${filename}" is empty. Existing specification content was preserved.`,
    };
  }
  if (ext === ".json" || trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return {
          valid: false,
          error: `Uploaded JSON in "${filename}" must be an OpenAPI object. Existing specification content was preserved.`,
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid JSON syntax";
      return {
        valid: false,
        error: `Invalid JSON in "${filename}": ${msg}. Existing specification content was preserved.`,
      };
    }
  }
  return { valid: true };
}
