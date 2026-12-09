import { useState, useRef, useEffect, useMemo } from "react";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { useUploadSalesProyectoDocumentsModal } from "@/hooks/upload-sales-proyecto-documents-modal";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Upload,
    FileText,
    X,
    CheckCircle2,
    Loader2,
    RotateCcw,
} from "lucide-react";
import { cn } from "@/lib/utils";
import {
    DOCUMENT_UPLOAD_RULE,
    formatFileSize,
    uploadFileToConvexStorage,
    validateAttachmentFiles,
} from "@/lib/attachments";
import { toast } from "sonner";
import { Id } from "../../../convex/_generated/dataModel";

type FileUpload = {
    file: File;
    nombre: string;
    descripcion: string;
    type: string;
    status: "pending" | "uploading" | "success" | "error";
    error?: string;
};

const createFileUploads = (files: File[]): FileUpload[] =>
    files.map((file) => ({
        file,
        nombre: file.name,
        descripcion: "",
        type: "Otro",
        status: "pending",
    }));

const DOCUMENT_TYPES = [
    "Factura",
    "Comprobante",
    "Cotización",
    "Contrato",
    "Recibo",
    "Orden de Compra",
    "Minuta",
    "Otro"
];

export default function UploadSalesProyectoDocumentsModal() {
    const { isAuthenticated } = useConvexAuth();
    const {
        isOpen,
        onClose,
        salesProyectoId: initialSalesProyectoId,
        transactionId: initialTransactionId,
        folderId: initialFolderId,
        initialFiles,
    } = useUploadSalesProyectoDocumentsModal();
    const fileInputRef = useRef<HTMLInputElement>(null);

    const [files, setFiles] = useState<FileUpload[]>([]);
    const [isUploading, setIsUploading] = useState(false);
    const [isDragActive, setIsDragActive] = useState(false);
    const [selectedSalesProyectoId, setSelectedSalesProyectoId] = useState<Id<"sales_projects"> | undefined>(undefined);
    const [selectedTransactionId, setSelectedTransactionId] = useState<Id<"sales_transacciones"> | undefined>(undefined);
    const [targetFolderId, setTargetFolderId] = useState<Id<"document_folders"> | undefined>(undefined);

    // Queries
    const salesProjects = useQuery(api.sales_projects.getAll, isOpen && isAuthenticated ? {} : "skip");
    const transactions = useQuery(
        api.sales_transacciones_queries.getBySalesProyecto,
        isOpen && isAuthenticated && selectedSalesProyectoId
            ? { sales_proyecto_id: selectedSalesProyectoId }
            : "skip"
    );
    const salesMetadata = useQuery(
        api.documentos.getSalesProjectFileManagerMetadata,
        isOpen && isAuthenticated && selectedSalesProyectoId
            ? { sales_proyecto: selectedSalesProyectoId }
            : "skip"
    );

    // Mutations
    const generateUploadUrl = useMutation(api.documentos.generateUploadUrl);
    const createDocument = useMutation(api.documentos.createWithStorage);

    // Initialize with provided values if any
    useEffect(() => {
        if (isOpen) {
            setSelectedSalesProyectoId(initialSalesProyectoId);
            setSelectedTransactionId(initialTransactionId);
            setTargetFolderId(initialFolderId);
            const { valid, rejected } = validateAttachmentFiles(initialFiles, DOCUMENT_UPLOAD_RULE);
            if (rejected.length > 0) {
                toast.error("Algunos archivos no son válidos", {
                    description: rejected.map((item) => `${item.file.name}: ${item.reason}`).join(" "),
                });
            }
            setFiles(createFileUploads(valid));
            setIsDragActive(false);
        }
    }, [isOpen, initialSalesProyectoId, initialTransactionId, initialFolderId, initialFiles]);

    // Filter and format transactions for display
    const formattedTransactions = useMemo(() => {
        if (!transactions) return [];

        return transactions.map(tx => ({
            id: tx._id,
            label: `${tx.fecha} - ${tx.tipo_pago} - $${tx.monto_total.toLocaleString('es-MX')} - ${tx.nombre_cliente || 'Sin cliente'}`,
            factura: tx.factura,
        }));
    }, [transactions]);

    const destinationFolder = targetFolderId
        ? salesMetadata?.folders.find((folder) => folder?._id === targetFolderId)
        : undefined;
    const destinationLabel = targetFolderId
        ? destinationFolder?.nombre || "Carpeta seleccionada"
        : "Organización automática por tipo";

    const addFiles = (incoming: File[]) => {
        const { valid, rejected } = validateAttachmentFiles(incoming, DOCUMENT_UPLOAD_RULE);
        if (rejected.length > 0) {
            toast.error("Algunos archivos fueron rechazados", {
                description: rejected.map((entry) => `${entry.file.name}: ${entry.reason}`).join(" "),
            });
        }
        if (valid.length === 0) return;

        setFiles((previousFiles) => {
            const existingKeys = new Set(
                previousFiles.map(
                    ({ file }) => `${file.name}:${file.size}:${file.lastModified}`,
                ),
            );
            const uniqueFiles = valid.filter(
                (file) => !existingKeys.has(`${file.name}:${file.size}:${file.lastModified}`),
            );
            return [...previousFiles, ...createFileUploads(uniqueFiles)];
        });
    };

    const handleFileSelect = (event: React.ChangeEvent<HTMLInputElement>) => {
        if (event.target.files) {
            addFiles(Array.from(event.target.files));
        }
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
    };

    const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
        event.preventDefault();
        event.stopPropagation();
        setIsDragActive(false);
        addFiles(Array.from(event.dataTransfer.files));
    };

    const updateFile = (index: number, updates: Partial<FileUpload>) => {
        setFiles(prev => prev.map((file, i) =>
            i === index ? { ...file, ...updates } : file
        ));
    };

    const removeFile = (index: number) => {
        setFiles(prev => prev.filter((_, i) => i !== index));
    };

    const uploadSingleFile = async (fileUpload: FileUpload, index: number): Promise<boolean> => {
        if (!selectedSalesProyectoId) {
            updateFile(index, { status: "error", error: "Selecciona un proyecto de ventas" });
            return false;
        }

        try {
            updateFile(index, { status: "uploading", error: undefined });

            const { storageId, contentType } = await uploadFileToConvexStorage(
                fileUpload.file,
                () => generateUploadUrl(),
                DOCUMENT_UPLOAD_RULE,
            );

            await createDocument({
                nombre: fileUpload.nombre,
                descripcion: fileUpload.descripcion,
                storage_id: storageId,
                type: fileUpload.type,
                size: fileUpload.file.size,
                mime_type: contentType,
                sales_proyecto: selectedSalesProyectoId,
                sales_transaccion_id: selectedTransactionId,
                folder_id: targetFolderId,
            });

            updateFile(index, { status: "success" });
            return true;
        } catch (error) {
            console.error("Error uploading file:", error);
            updateFile(index, {
                status: "error",
                error: error instanceof Error ? error.message : "Error al subir el archivo"
            });
            return false;
        }
    };

    const handleRetryFile = async (index: number) => {
        const target = files[index];
        if (!target || isUploading) return;
        setIsUploading(true);
        await uploadSingleFile(target, index);
        setIsUploading(false);
    };

    const handleUploadAll = async () => {
        if (!selectedSalesProyectoId) {
            toast.error("Por favor selecciona un proyecto de ventas");
            return;
        }

        const pendingFiles = files
            .map((file, index) => ({ file, index }))
            .filter(({ file }) => file.status === "pending" || file.status === "error");

        if (pendingFiles.length === 0) {
            toast.error("No hay archivos pendientes para subir");
            return;
        }

        setIsUploading(true);

        let successCount = 0;
        let errorCount = 0;

        for (const { file, index } of pendingFiles) {
            const success = await uploadSingleFile(file, index);
            if (success) successCount++;
            else errorCount++;
        }

        setIsUploading(false);

        if (errorCount === 0) {
            toast.success(`${successCount} documento(s) subido(s) correctamente`);
            setTimeout(() => {
                handleClose();
            }, 1200);
        } else {
            toast.error(`${successCount} exitoso(s), ${errorCount} fallido(s)`);
        }
    };

    const handleClose = () => {
        setFiles([]);
        setIsDragActive(false);
        setSelectedSalesProyectoId(undefined);
        setSelectedTransactionId(undefined);
        setTargetFolderId(undefined);
        onClose();
    };

    const getStatusIcon = (status: FileUpload["status"]) => {
        switch (status) {
            case "uploading":
                return <Loader2 className="h-4 w-4 animate-spin text-info" />;
            case "success":
                return <CheckCircle2 className="h-4 w-4 text-success" />;
            case "error":
                return <X className="h-4 w-4 text-destructive" />;
            default:
                return <FileText className="h-4 w-4 text-subtle-foreground" />;
        }
    };

    const pendingCount = files.filter(f => f.status === "pending" || f.status === "error").length;
    const canUpload = Boolean(selectedSalesProyectoId && pendingCount > 0 && !isUploading);

    return (
        <Dialog open={isOpen} onOpenChange={handleClose}>
            <DialogContent data-square-modal="" className="max-w-4xl max-h-[90vh] overflow-y-auto rounded-none">
                <DialogHeader>
                    <DialogTitle className="text-2xl font-normal">Subir Documentos de Ventas</DialogTitle>
                    <DialogDescription>
                        Sube múltiples documentos a la vez.
                        <span className="mt-1 block">
                            Destino: <span className="font-medium text-foreground">{destinationLabel}</span>
                        </span>
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-6">
                    {/* Project and Transaction Selection */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* Sales Project Selection */}
                        <div className="space-y-2">
                            <Label htmlFor="sales-project-select">
                                Proyecto de Ventas <span className="text-destructive">*</span>
                            </Label>
                            <Select
                                value={selectedSalesProyectoId}
                                onValueChange={(value) => {
                                    const nextId = value as Id<"sales_projects">;
                                    setSelectedSalesProyectoId(nextId);
                                    setSelectedTransactionId(undefined);
                                    if (nextId !== initialSalesProyectoId) {
                                        setTargetFolderId(undefined);
                                    }
                                }}
                                disabled={isUploading}
                            >
                                <SelectTrigger id="sales-project-select" className="rounded-none">
                                    <SelectValue placeholder="Selecciona un proyecto" />
                                </SelectTrigger>
                                <SelectContent data-square-modal="">
                                    {salesProjects?.map((project) => (
                                        <SelectItem key={project._id} value={project._id}>
                                            {project.nombre}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>

                        {/* Transaction Selection */}
                        <div className="space-y-2">
                            <Label htmlFor="transaction-select">
                                Transacción <span className="font-normal text-subtle-foreground">(opcional)</span>
                            </Label>
                            <Select
                                value={selectedTransactionId || "none"}
                                onValueChange={(value) =>
                                    setSelectedTransactionId(
                                        value === "none" ? undefined : (value as Id<"sales_transacciones">),
                                    )
                                }
                                disabled={!selectedSalesProyectoId || isUploading}
                            >
                                <SelectTrigger id="transaction-select" className="rounded-none">
                                    <SelectValue placeholder={
                                        !selectedSalesProyectoId
                                            ? "Primero selecciona un proyecto"
                                            : "Sin transacción"
                                    } />
                                </SelectTrigger>
                                <SelectContent data-square-modal="">
                                    <SelectItem value="none">Sin transacción</SelectItem>
                                    {formattedTransactions.length === 0 ? (
                                        <div className="px-2 py-4 text-sm text-muted-foreground text-center">
                                            No hay transacciones disponibles
                                        </div>
                                    ) : (
                                        formattedTransactions.map((tx) => (
                                            <SelectItem key={tx.id} value={tx.id}>
                                                {tx.label}
                                            </SelectItem>
                                        ))
                                    )}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>

                    {/* Upload Area */}
                    <div
                        className={cn(
                            "rounded-none border-2 border-dashed p-8 text-center transition-colors",
                            isDragActive
                                ? "border-foreground bg-background"
                                : "border-border-strong hover:border-border-strong",
                        )}
                        onDragEnter={(event) => {
                            event.preventDefault();
                            setIsDragActive(true);
                        }}
                        onDragLeave={(event) => {
                            event.preventDefault();
                            setIsDragActive(false);
                        }}
                        onDragOver={(event) => {
                            event.preventDefault();
                            event.dataTransfer.dropEffect = "copy";
                        }}
                        onDrop={handleDrop}
                    >
                        <input
                            ref={fileInputRef}
                            type="file"
                            multiple
                            onChange={handleFileSelect}
                            className="hidden"
                            accept={DOCUMENT_UPLOAD_RULE.accept}
                        />
                        <Upload className="h-12 w-12 text-subtle-foreground mx-auto mb-4" />
                        <p className="text-sm text-muted-foreground mb-2">
                            {isDragActive
                                ? "Suelta los archivos para agregarlos"
                                : "Arrastra archivos aquí o haz clic para seleccionar (máx. 50 MB)"}
                        </p>
                        <Button
                            type="button"
                            variant="outline"
                            className="rounded-none"
                            onClick={() => fileInputRef.current?.click()}
                            disabled={isUploading}
                        >
                            Seleccionar Archivos
                        </Button>
                    </div>

                    {/* Files List */}
                    {files.length > 0 && (
                        <div className="space-y-4">
                            <div className="flex items-center justify-between">
                                <h3 className="text-lg font-medium">
                                    Archivos ({files.length})
                                </h3>
                                {pendingCount > 0 && (
                                    <span className="text-sm text-muted-foreground">
                                        {pendingCount} pendiente(s)
                                    </span>
                                )}
                            </div>

                            <div className="space-y-4 max-h-[400px] overflow-y-auto">
                                {files.map((fileUpload, index) => (
                                    <div
                                        key={`${fileUpload.file.name}-${fileUpload.file.lastModified}-${index}`}
                                        className={cn(
                                            "border rounded-none p-4 space-y-3",
                                            fileUpload.status === "success" && "bg-success-muted border-success-border",
                                            fileUpload.status === "error" && "bg-danger-muted border-danger-border"
                                        )}
                                    >
                                        {/* Header */}
                                        <div className="flex items-start justify-between gap-4">
                                            <div className="flex items-center gap-3 flex-1 min-w-0">
                                                {getStatusIcon(fileUpload.status)}
                                                <div className="flex-1 min-w-0">
                                                    <p className="text-sm font-medium truncate">
                                                        {fileUpload.file.name}
                                                    </p>
                                                    <p className="text-xs text-muted-foreground">
                                                        {formatFileSize(fileUpload.file.size)}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                {fileUpload.status === "error" && (
                                                    <Button
                                                        type="button"
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-8 rounded-none"
                                                        onClick={() => void handleRetryFile(index)}
                                                        disabled={isUploading}
                                                    >
                                                        <RotateCcw className="h-3.5 w-3.5 mr-1" aria-hidden="true" />
                                                        Reintentar
                                                    </Button>
                                                )}
                                                {(fileUpload.status === "pending" || fileUpload.status === "error") && (
                                                    <Button
                                                        type="button"
                                                        variant="ghost"
                                                        size="sm"
                                                        className="rounded-none"
                                                        aria-label={`Quitar ${fileUpload.file.name}`}
                                                        onClick={() => removeFile(index)}
                                                        disabled={isUploading}
                                                    >
                                                        <X className="h-4 w-4" aria-hidden="true" />
                                                    </Button>
                                                )}
                                            </div>
                                        </div>

                                        {/* Error Message */}
                                        {fileUpload.status === "error" && fileUpload.error && (
                                            <p className="text-xs text-destructive">{fileUpload.error}</p>
                                        )}

                                        {/* Edit Fields (only for pending or failed files) */}
                                        {(fileUpload.status === "pending" || fileUpload.status === "error") && (
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                                <div className="space-y-1">
                                                    <Label htmlFor={`sales-nombre-${index}`} className="text-xs">
                                                        Nombre
                                                    </Label>
                                                    <Input
                                                        id={`sales-nombre-${index}`}
                                                        value={fileUpload.nombre}
                                                        onChange={(e) => updateFile(index, { nombre: e.target.value })}
                                                        disabled={isUploading}
                                                        className="h-8 rounded-none text-sm"
                                                    />
                                                </div>
                                                <div className="space-y-1">
                                                    <Label htmlFor={`sales-type-${index}`} className="text-xs">
                                                        Tipo
                                                    </Label>
                                                    <Select
                                                        value={fileUpload.type}
                                                        onValueChange={(value) => updateFile(index, { type: value })}
                                                        disabled={isUploading}
                                                    >
                                                        <SelectTrigger id={`sales-type-${index}`} className="h-8 rounded-none text-sm">
                                                            <SelectValue />
                                                        </SelectTrigger>
                                                        <SelectContent data-square-modal="">
                                                            {DOCUMENT_TYPES.map((type) => (
                                                                <SelectItem key={type} value={type}>
                                                                    {type}
                                                                </SelectItem>
                                                            ))}
                                                        </SelectContent>
                                                    </Select>
                                                </div>
                                                <div className="col-span-2 space-y-1">
                                                    <Label htmlFor={`sales-descripcion-${index}`} className="text-xs">
                                                        Descripción
                                                    </Label>
                                                    <Textarea
                                                        id={`sales-descripcion-${index}`}
                                                        value={fileUpload.descripcion}
                                                        onChange={(e) => updateFile(index, { descripcion: e.target.value })}
                                                        disabled={isUploading}
                                                        className="h-16 rounded-none text-sm resize-none"
                                                        placeholder="Descripción opcional"
                                                    />
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Actions */}
                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <Button
                            type="button"
                            variant="outline"
                            className="rounded-none"
                            onClick={handleClose}
                            disabled={isUploading}
                        >
                            Cancelar
                        </Button>
                        <Button
                            type="button"
                            className="rounded-none"
                            onClick={handleUploadAll}
                            disabled={!canUpload}
                        >
                            {isUploading ? (
                                <>
                                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                                    Subiendo...
                                </>
                            ) : (
                                `Subir ${pendingCount} archivo(s)`
                            )}
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
