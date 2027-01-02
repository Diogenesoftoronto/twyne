declare module "mammoth/mammoth.browser" {
  export interface ConversionResult {
    value: string;
    messages: Array<{ type: string; message: string }>;
  }

  export function convertToHtml(
    input: { arrayBuffer: ArrayBuffer },
    options?: { styleMap?: string[] },
  ): Promise<ConversionResult>;

  /** The document's text alone, paragraphs separated by blank lines. */
  export function extractRawText(input: {
    arrayBuffer: ArrayBuffer;
  }): Promise<ConversionResult>;
}
