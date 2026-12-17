// STUB: remove once tus-js-client is installed
declare module "tus-js-client" {
  export interface PreviousUpload {
    size: number | null;
    metadata: Record<string, string>;
    creationTime: string;
    urlStorageKey: string;
    uploadUrl: string;
    parallelUploadUrls?: string[];
  }

  export interface UploadOptions {
    endpoint?: string;
    uploadUrl?: string | null;
    metadata?: Record<string, string>;
    headers?: Record<string, string>;
    chunkSize?: number;
    retryDelays?: number[] | null;
    uploadDataDuringCreation?: boolean;
    removeFingerprintOnSuccess?: boolean;
    onError?: (error: Error) => void;
    onProgress?: (bytesUploaded: number, bytesTotal: number) => void;
    onSuccess?: () => void;
  }

  export class Upload {
    file: File | Blob;
    options: UploadOptions;
    url: string | null;

    constructor(file: File | Blob, options: UploadOptions);

    start(): void;
    abort(shouldTerminate?: boolean): Promise<void>;
    findPreviousUploads(): Promise<PreviousUpload[]>;
    resumeFromPreviousUpload(previousUpload: PreviousUpload): void;
  }
}
