// Minimal types for the parts of `qrcode` (1.5.x) that PerpsX uses.
declare module 'qrcode' {
  type ErrorCorrectionLevel = 'L' | 'M' | 'Q' | 'H';
  interface QRCodeOptions { errorCorrectionLevel?: ErrorCorrectionLevel; margin?: number; width?: number; color?: { dark?: string; light?: string } }
  interface QRCodeSegment { data: Uint8Array | string; mode: unknown }
  interface QRCodeModel { modules: { size: number; get(row: number, col: number): boolean | number }; segments: QRCodeSegment[] }
  export function create(text: string, options?: QRCodeOptions): QRCodeModel;
  export function toString(text: string, options?: QRCodeOptions & { type?: 'svg' | 'utf8' | 'terminal' }): Promise<string>;
  const QRCode: { create: typeof create; toString: typeof toString };
  export default QRCode;
}
