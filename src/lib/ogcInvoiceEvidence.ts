import type { Id } from "../../convex/_generated/dataModel";
import {
  OGC_INVOICE_UPLOAD_RULE,
  uploadFileToConvexStorage,
  validateAttachmentFile,
} from "./attachments";

export const MAX_OGC_INVOICE_FILE_SIZE = OGC_INVOICE_UPLOAD_RULE.maxSizeBytes;
export const OGC_INVOICE_FILE_ACCEPT = OGC_INVOICE_UPLOAD_RULE.accept;

export type OgcInvoiceProof = {
  storage_id: Id<"_storage">;
  nombre: string;
  type: string;
  size: number;
  uploaded_at: number;
};

export function validateOgcInvoiceFile(file: File): string | null {
  return validateAttachmentFile(file, OGC_INVOICE_UPLOAD_RULE);
}

export async function uploadOgcInvoiceProof(
  file: File,
  generateUploadUrl: () => Promise<string>,
): Promise<OgcInvoiceProof> {
  const { storageId, contentType } = await uploadFileToConvexStorage(
    file,
    generateUploadUrl,
    OGC_INVOICE_UPLOAD_RULE,
  );
  return {
    storage_id: storageId,
    nombre: file.name,
    type: contentType,
    size: file.size,
    uploaded_at: Date.now(),
  };
}
