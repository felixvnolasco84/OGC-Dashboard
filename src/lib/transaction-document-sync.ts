import { toast } from "sonner";

type SyncPage = { linked: number; unverified: string[]; cursor: string | null };

export async function syncTransactionDocuments(readPage: (cursor: string | null) => Promise<SyncPage>) {
  let cursor: string | null = null;
  let linked = 0;
  let pending = 0;
  const sample: string[] = [];
  do {
    const result = await readPage(cursor);
    linked += result.linked;
    pending += result.unverified.length;
    sample.push(...result.unverified.slice(0, Math.max(0, 5 - sample.length)));
    cursor = result.cursor;
  } while (cursor !== null);

  toast.success("Sincronización completada", {
    description: `${linked} documentos vinculados · ${pending} pendientes de revisión`,
  });
  if (pending) {
    const remaining = pending - sample.length;
    toast.info("Documentos pendientes de revisión", {
      description: `${sample.join(", ")}${remaining ? ` y ${remaining} más.` : ""}`,
    });
  }
}
