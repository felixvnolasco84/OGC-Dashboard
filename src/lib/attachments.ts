import type { Id } from "../../convex/_generated/dataModel";

export type AttachmentPreviewKind = "pdf" | "image" | "unsupported";

export type AttachmentValidationRule = {
  maxSizeBytes: number;
  maxSizeLabel: string;
  accept: string;
  allowedExtensions: readonly string[];
  allowedMimePrefixes?: readonly string[];
  allowedMimeTypes?: readonly string[];
  invalidTypeMessage: string;
  requireNonEmpty?: boolean;
};

const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
  gif: "image/gif",
  bmp: "image/bmp",
  tif: "image/tiff",
  tiff: "image/tiff",
  svg: "image/svg+xml",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  csv: "text/csv",
  xml: "application/xml",
  txt: "text/plain",
  zip: "application/zip",
};

const IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "heic",
  "heif",
  "tif",
  "tiff",
  "svg",
]);

export const DOCUMENT_UPLOAD_RULE: AttachmentValidationRule = {
  maxSizeBytes: 50 * 1024 * 1024,
  maxSizeLabel: "50 MB",
  accept:
    "application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.bmp,.tif,.tiff,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.xml,.txt,.zip",
  allowedExtensions: [
    "pdf",
    "jpg",
    "jpeg",
    "png",
    "webp",
    "heic",
    "heif",
    "gif",
    "bmp",
    "tif",
    "tiff",
    "doc",
    "docx",
    "xls",
    "xlsx",
    "ppt",
    "pptx",
    "csv",
    "xml",
    "txt",
    "zip",
  ],
  allowedMimePrefixes: ["image/"],
  allowedMimeTypes: [
    "application/pdf",
    "application/x-pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "application/vnd.ms-powerpoint",
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "text/csv",
    "application/csv",
    "application/xml",
    "text/xml",
    "text/plain",
    "application/zip",
    "application/x-zip-compressed",
  ],
  invalidTypeMessage:
    "Formato no permitido. Usa PDF, imágenes, Office (Word/Excel/PowerPoint), CSV, XML, TXT o ZIP.",
  requireNonEmpty: true,
};

export const PLAN_UPLOAD_RULE: AttachmentValidationRule = {
  maxSizeBytes: 50 * 1024 * 1024,
  maxSizeLabel: "50 MB",
  accept: "application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp",
  allowedExtensions: ["pdf", "jpg", "jpeg", "png", "webp"],
  allowedMimeTypes: [
    "application/pdf",
    "application/x-pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
  ],
  invalidTypeMessage: "Formato no compatible. Usa PDF, JPG, PNG o WebP.",
  requireNonEmpty: true,
};

export const RFI_UPLOAD_RULE: AttachmentValidationRule = {
  maxSizeBytes: 25 * 1024 * 1024,
  maxSizeLabel: "25 MB",
  accept: "image/*,.pdf,.doc,.docx,.xls,.xlsx",
  allowedExtensions: [
    "pdf",
    "jpg",
    "jpeg",
    "png",
    "webp",
    "heic",
    "heif",
    "gif",
    "bmp",
    "tif",
    "tiff",
    "doc",
    "docx",
    "xls",
    "xlsx",
  ],
  allowedMimePrefixes: ["image/"],
  allowedMimeTypes: [
    "application/pdf",
    "application/x-pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "application/vnd.ms-excel",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ],
  invalidTypeMessage: "Formato no compatible. Usa imágenes, PDF, Word o Excel.",
  requireNonEmpty: true,
};

export const OGC_INVOICE_UPLOAD_RULE: AttachmentValidationRule = {
  maxSizeBytes: 20 * 1024 * 1024,
  maxSizeLabel: "20 MB",
  accept:
    "application/pdf,image/*,.pdf,.jpg,.jpeg,.png,.webp,.heic,.heif,.gif,.bmp,.tif,.tiff",
  allowedExtensions: [
    "pdf",
    "jpg",
    "jpeg",
    "png",
    "webp",
    "heic",
    "heif",
    "gif",
    "bmp",
    "tif",
    "tiff",
  ],
  allowedMimePrefixes: ["image/"],
  allowedMimeTypes: ["application/pdf", "application/x-pdf"],
  invalidTypeMessage: "Selecciona un PDF o una imagen.",
  requireNonEmpty: true,
};

export function getFileExtension(name?: string | null): string {
  if (!name) return "";
  const clean = name.split(/[?#]/)[0] || "";
  const lastDot = clean.lastIndexOf(".");
  if (lastDot < 0 || lastDot === clean.length - 1) return "";
  return clean.slice(lastDot + 1).trim().toLowerCase();
}

export function formatFileSize(bytes?: number | null): string {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes)) return "--";
  if (bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function resolveMimeType(file: Pick<File, "name" | "type">): string {
  const raw = (file.type || "").trim().toLowerCase();
  const ext = getFileExtension(file.name);
  if (!raw || raw === "application/octet-stream" || raw === "application/x-pdf") {
    return MIME_BY_EXTENSION[ext] || "application/octet-stream";
  }
  return file.type;
}

export function isPdfFile(item: {
  mimeType?: string | null;
  name?: string | null;
  url?: string | null;
}): boolean {
  const mime = (item.mimeType || "").trim().toLowerCase();
  if (mime === "application/pdf" || mime === "application/x-pdf") return true;
  if (mime && mime !== "application/octet-stream") return false;
  return getFileExtension(item.name) === "pdf" || getFileExtension(item.url) === "pdf";
}

export function isImageFile(item: {
  mimeType?: string | null;
  name?: string | null;
  url?: string | null;
}): boolean {
  const mime = (item.mimeType || "").trim().toLowerCase();
  if (mime.startsWith("image/")) return true;
  if (mime && mime !== "application/octet-stream") return false;
  return IMAGE_EXTENSIONS.has(getFileExtension(item.name) || getFileExtension(item.url));
}

export function getPreviewKind(item: {
  mimeType?: string | null;
  name?: string | null;
  url?: string | null;
}): AttachmentPreviewKind {
  if (isPdfFile(item)) return "pdf";
  if (isImageFile(item)) return "image";
  return "unsupported";
}

export function validateAttachmentFile(
  file: File,
  rule: AttachmentValidationRule,
): string | null {
  const ext = getFileExtension(file.name);
  const contentType = (file.type || "").trim().toLowerCase();
  const genericType = !contentType || contentType === "application/octet-stream";

  const extensionAllowed = ext !== "" && rule.allowedExtensions.includes(ext);
  const mimeAllowed =
    !genericType &&
    ((rule.allowedMimeTypes?.includes(contentType) ?? false) ||
      (rule.allowedMimePrefixes?.some((prefix) => contentType.startsWith(prefix)) ?? false));

  if (!extensionAllowed && !mimeAllowed) {
    return rule.invalidTypeMessage;
  }

  if (extensionAllowed && !genericType) {
    const isPdf = ext === "pdf";
    const isImage = IMAGE_EXTENSIONS.has(ext);
    if (isPdf && contentType !== "application/pdf" && contentType !== "application/x-pdf") {
      return "El tipo del archivo no coincide con su extensión.";
    }
    if (isImage && !contentType.startsWith("image/")) {
      return "El tipo del archivo no coincide con su extensión.";
    }
  }

  if (rule.requireNonEmpty !== false && file.size <= 0) {
    return `El archivo ${file.name} está vacío.`;
  }
  if (file.size > rule.maxSizeBytes) {
    return `El archivo supera el límite de ${rule.maxSizeLabel}.`;
  }
  return null;
}

export function validateAttachmentFiles(
  files: File[],
  rule: AttachmentValidationRule,
): { valid: File[]; rejected: Array<{ file: File; reason: string }> } {
  const valid: File[] = [];
  const rejected: Array<{ file: File; reason: string }> = [];

  for (const file of files) {
    const reason = validateAttachmentFile(file, rule);
    if (reason) rejected.push({ file, reason });
    else valid.push(file);
  }

  return { valid, rejected };
}

export async function uploadFileToConvexStorage(
  file: File,
  generateUploadUrl: () => Promise<string>,
  rule?: AttachmentValidationRule,
): Promise<{ storageId: Id<"_storage">; contentType: string }> {
  if (rule) {
    const validationError = validateAttachmentFile(file, rule);
    if (validationError) throw new Error(validationError);
  }
  const uploadUrl = await generateUploadUrl();
  const contentType = resolveMimeType(file);
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!response.ok) {
    throw new Error(`No se pudo subir ${file.name}.`);
  }
  const body = (await response.json()) as { storageId?: string };
  if (!body.storageId) {
    throw new Error(`La carga de ${file.name} no devolvió un identificador.`);
  }
  return {
    storageId: body.storageId as Id<"_storage">,
    contentType,
  };
}
