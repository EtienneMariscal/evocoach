/** Los caracteres, no las unidades UTF-16: así cuenta `char_length` en la base de datos. */
export const lengthOf = (text: string) => [...text].length;
