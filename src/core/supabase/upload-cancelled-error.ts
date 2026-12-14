/**
 * La subida se canceló a petición de quien la lanzó (`signal`): no es un fallo, y quien cancela no quiere un aviso. Vive aparte de
 * `storage-upload.ts` para que quien solo necesita reconocerla (un hook) no cargue el módulo nativo de archivos.
 */
export class UploadCancelledError extends Error {
  constructor() {
    super('upload_cancelled');
    Object.setPrototypeOf(this, new.target.prototype);
    this.name = 'UploadCancelledError';
  }
}
