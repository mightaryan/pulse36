declare module 'pdf-parse/lib/pdf.js/v1.10.100/build/pdf.js' {
  interface PdfTextContent {
    items: Array<{ str?: string; transform?: number[] }>;
  }
  interface PdfPageProxy {
    getTextContent(options?: {
      normalizeWhitespace?: boolean;
      disableCombineTextItems?: boolean;
    }): Promise<PdfTextContent>;
  }
  interface PdfDocumentProxy {
    numPages: number;
    getPage(pageNumber: number): Promise<PdfPageProxy>;
    destroy(): void;
  }
  const pdfjs: {
    disableWorker: boolean;
    getDocument(data: Buffer | Uint8Array): Promise<PdfDocumentProxy>;
  };
  export default pdfjs;
}
