import { describe, expect, it } from "vitest";
import {
  DOCUMENT_UPLOAD_RULE,
  OGC_INVOICE_UPLOAD_RULE,
  PLAN_UPLOAD_RULE,
  formatFileSize,
  getPreviewKind,
  resolveMimeType,
  validateAttachmentFile,
  validateAttachmentFiles,
} from "./attachments";

function makeFile(name: string, type: string, size: number): File {
  const content = new Uint8Array(Math.min(size, 16));
  const file = new File([content], name, { type });
  Object.defineProperty(file, "size", { value: size });
  return file;
}

describe("attachments helpers", () => {
  it("formats byte sizes consistently", () => {
    expect(formatFileSize(undefined)).toBe("--");
    expect(formatFileSize(0)).toBe("0 KB");
    expect(formatFileSize(512)).toBe("1 KB");
    expect(formatFileSize(1024 * 1024 * 2.5)).toBe("2.5 MB");
  });

  it("detects preview kind from mime type, filename, or url", () => {
    expect(getPreviewKind({ mimeType: "application/pdf", name: "doc.bin" })).toBe("pdf");
    expect(getPreviewKind({ name: "Plano.PDF" })).toBe("pdf");
    expect(getPreviewKind({ mimeType: "image/webp", name: "foto" })).toBe("image");
    expect(getPreviewKind({ url: "https://cdn.test/archivo.png?token=1" })).toBe("image");
    expect(getPreviewKind({ mimeType: "application/xml", name: "cfdi.xml" })).toBe("unsupported");
  });

  it("validates file types, spoofed extensions, empty files, and size limits", () => {
    const validPdf = makeFile("contrato.pdf", "application/pdf", 1024);
    const spoofedPdf = makeFile("fake.pdf", "image/png", 1024);
    const emptyFile = makeFile("vacio.pdf", "application/pdf", 0);
    const oversized = makeFile("pesado.pdf", "application/pdf", 60 * 1024 * 1024);
    const badExt = makeFile("script.exe", "application/octet-stream", 100);

    expect(validateAttachmentFile(validPdf, DOCUMENT_UPLOAD_RULE)).toBeNull();
    expect(validateAttachmentFile(spoofedPdf, PLAN_UPLOAD_RULE)).toContain("coincide");
    expect(validateAttachmentFile(emptyFile, DOCUMENT_UPLOAD_RULE)).toContain("vacío");
    expect(validateAttachmentFile(oversized, OGC_INVOICE_UPLOAD_RULE)).toContain("20 MB");
    expect(validateAttachmentFile(badExt, DOCUMENT_UPLOAD_RULE)).toBe(
      DOCUMENT_UPLOAD_RULE.invalidTypeMessage,
    );

    const batch = validateAttachmentFiles(
      [validPdf, spoofedPdf, badExt],
      DOCUMENT_UPLOAD_RULE,
    );
    expect(batch.valid).toEqual([validPdf]);
    expect(batch.rejected).toHaveLength(2);
  });

  it("resolves fallback MIME types for generic browser types", () => {
    expect(resolveMimeType({ name: "factura.xml", type: "" })).toBe("application/xml");
    expect(
      resolveMimeType({ name: "plano.pdf", type: "application/x-pdf" }),
    ).toBe("application/pdf");
    expect(
      resolveMimeType({ name: "foto.png", type: "image/png" }),
    ).toBe("image/png");
  });
});
