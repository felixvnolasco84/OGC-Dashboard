import { useState, useCallback, useRef } from 'react';
import { Upload, FileSpreadsheet, CheckCircle, XCircle, AlertCircle, Loader2 } from 'lucide-react';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';

// Types for better TypeScript support
type UploadResult = {
  success: boolean;
  message: string;
  data?: {
    successfulRecords?: number;
    failedRecords?: number;
    totalRecords?: number;
    fileName?: string;
    processedAt?: string;
  };
  errors?: string[];
};

const ExcelUploaderSection = () => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Configuración de la API - ajustar según tu backend
  const API_BASE_URL = 'https://ogcbackend-dyeqaacvbsb7cqhy.mexicocentral-01.azurewebsites.net/api'; // Cambiar por tu URL

  const handleDrag = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const droppedFile = e.dataTransfer.files[0];
      if (validateFile(droppedFile)) {
        setFile(droppedFile);
        setResult(null);
      }
    }
  }, []);

  const validateFile = (file: File): boolean => {
    if (!file) return false;

    const validExtensions = ['.xlsx', '.xls'];
    const fileExtension = file.name.toLowerCase().substring(file.name.lastIndexOf('.'));

    if (!validExtensions.includes(fileExtension)) {
      setResult({
        success: false,
        message: 'Solo se permiten archivos Excel (.xlsx, .xls).'
      });
      return false;
    }

    if (file.size > 10 * 1024 * 1024) { // 10MB
      setResult({
        success: false,
        message: 'El archivo excede el tamaño máximo permitido (10MB).'
      });
      return false;
    }

    return true;
  };

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile && validateFile(selectedFile)) {
      setFile(selectedFile);
      setResult(null);
    }
  };

  const uploadFile = async () => {
    if (!file) return;

    setUploading(true);
    setResult(null);

    try {
      const formData = new FormData();
      formData.append('file', file);

      const response = await fetch(`${API_BASE_URL}/excel/upload`, {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();

      if (response.ok) {
        setResult({
          success: true,
          data: data,
          message: 'Archivo procesado exitosamente'
        });
      } else {
        setResult({
          success: false,
          message: data.message || 'Error al procesar el archivo',
          errors: data.errors || []
        });
      }
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : 'Error desconocido';
      setResult({
        success: false,
        message: 'Error de conexión con el servidor',
        errors: [errorMessage]
      });
    } finally {
      setUploading(false);
    }
  };

  const resetUpload = () => {
    setFile(null);
    setResult(null);
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const formatFileSize = (bytes: number): string => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const getSuccessRate = (): number => {
    if (!result?.data) return 0;
    const total = result.data.totalRecords || 1;
    const successful = result.data.successfulRecords || 0;
    return Math.round((successful / total) * 100);
  };

  return (
    <div className="mx-auto min-w-0 max-w-4xl space-y-6 p-4 sm:p-6">
      <div className="text-center space-y-2">
        <h1 className="text-3xl font-bold text-foreground">Subir Archivo Excel</h1>
        <p className="text-muted-foreground">Sube tu archivo Excel para procesarlo automáticamente</p>
      </div>

      {/* Upload Section */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" />
            Seleccionar Archivo
          </CardTitle>
          <CardDescription>
            Arrastra y suelta tu archivo Excel aquí o haz clic para seleccionar
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls"
            onChange={handleFileInput}
            className="hidden"
          />
          <div
            className={`border-2 border-dashed rounded-lg p-4 text-center transition-colors sm:p-8 ${dragActive
                ? 'border-info bg-info-muted'
                : file
                  ? 'border-success bg-success-muted'
                  : 'border-border-strong hover:border-border-strong'
              }`}
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
          >
            {file ? (
              <div className="space-y-4">
                <div className="flex items-center justify-center gap-3">
                  <FileSpreadsheet className="h-8 w-8 shrink-0 text-success" aria-hidden="true" />
                  <div className="min-w-0 text-left">
                    <p className="font-medium text-foreground [overflow-wrap:anywhere]">{file.name}</p>
                    <p className="text-sm text-muted-foreground">{formatFileSize(file.size)}</p>
                  </div>
                </div>
                <div className="flex flex-col justify-center gap-2 min-[480px]:flex-row">
                  <Button onClick={uploadFile} disabled={uploading}>
                    {uploading ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Procesando...
                      </>
                    ) : (
                      <>
                        <Upload className="mr-2 h-4 w-4" />
                        Subir Archivo
                      </>
                    )}
                  </Button>
                  <Button variant="outline" onClick={resetUpload} disabled={uploading}>
                    Cancelar
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="flex justify-center">
                  <Upload className="h-12 w-12 text-subtle-foreground" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-lg font-medium text-foreground">
                    Selecciona un archivo Excel
                  </p>
                  <p className="text-muted-foreground">Archivos soportados: .xlsx, .xls (máx. 10MB)</p>
                </div>
                <div>
                  <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
                    Explorar Archivos
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Progress Bar */}
      {uploading && (
        <Card>
          <CardContent className="pt-6">
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span>Procesando archivo...</span>
                <span>Por favor espera</span>
              </div>
              <Progress value={45} className="h-2" />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Results Section */}
      {result && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {result.success ? (
                <CheckCircle className="h-5 w-5 text-success" aria-hidden="true" />
              ) : (
                <XCircle className="h-5 w-5 text-danger" aria-hidden="true" />
              )}
              Resultado del Procesamiento
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {result.success ? (
              <div className="space-y-4">
                <Alert>
                  <CheckCircle className="h-4 w-4" aria-hidden="true" />
                  <AlertTitle>¡Éxito!</AlertTitle>
                  <AlertDescription>{result.message}</AlertDescription>
                </Alert>

                {result.data && (
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="text-center p-4 bg-success-muted rounded-lg">
                      <div className="text-2xl font-bold text-success">
                        {result.data.successfulRecords || 0}
                      </div>
                      <div className="text-sm text-success">Registros exitosos</div>
                    </div>
                    <div className="text-center p-4 bg-danger-muted rounded-lg">
                      <div className="text-2xl font-bold text-danger">
                        {result.data.failedRecords || 0}
                      </div>
                      <div className="text-sm text-danger">Registros fallidos</div>
                    </div>
                    <div className="text-center p-4 bg-info-muted rounded-lg">
                      <div className="text-2xl font-bold text-info">
                        {result.data.totalRecords || 0}
                      </div>
                      <div className="text-sm text-info">Total procesados</div>
                    </div>
                  </div>
                )}

                {result.data && (result.data.totalRecords || 0) > 0 && (
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span>Tasa de éxito</span>
                      <span>{getSuccessRate()}%</span>
                    </div>
                    <Progress value={getSuccessRate()} className="h-2" />
                  </div>
                )}

                <div className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Badge variant="outline">
                    {result.data?.fileName || file?.name}
                  </Badge>
                  <span>•</span>
                  <span>
                    Procesado el {new Date(result.data?.processedAt || Date.now()).toLocaleString('es-ES')}
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <Alert variant="destructive">
                  <XCircle className="h-4 w-4" />
                  <AlertTitle>Error</AlertTitle>
                  <AlertDescription>{result.message}</AlertDescription>
                </Alert>

                {result.errors && result.errors.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="font-medium text-foreground">Detalles del error:</h4>
                    <div className="bg-danger-muted border border-danger-border rounded-lg p-4 max-h-60 overflow-y-auto">
                      {result.errors.map((error, index) => (
                        <div key={index} className="text-sm text-danger mb-1">
                          • {error}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <Separator />

            <div className="flex flex-wrap gap-2">
              <Button onClick={resetUpload} variant="outline">
                Subir Otro Archivo
              </Button>
              {result.success && (
                <Button variant="default">
                  Ver Registros Procesados
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Instructions */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertCircle className="h-5 w-5" />
            Instrucciones
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2 text-sm text-muted-foreground">
            <li>• Asegúrate de que tu archivo Excel tenga el formato correcto</li>
            <li>• La primera fila debe contener los encabezados: PARTIDA, FAMILIA, SUBPARTIDA, etc.</li>
            <li>• El archivo no debe exceder los 10MB de tamaño</li>
            <li>• Solo se aceptan archivos con extensión .xlsx o .xls</li>
            <li>• Los registros duplicados serán ignorados automáticamente</li>
          </ul>
        </CardContent>
      </Card>
    </div>
  );
};

export default ExcelUploaderSection;
