/* global EMAIL, http, json, output */
// Lee en Mailpit (el buzón de Supabase local) el código del último correo a EMAIL y lo deja en `output.code`. Lo ejecuta Maestro en la máquina que lanza
// el flujo, no en el móvil: por eso `127.0.0.1`.
const mailpit = 'http://127.0.0.1:54324/api/v1';
const found = json(http.get(mailpit + '/search?query=' + encodeURIComponent('to:' + EMAIL)).body);
if (!found.messages || found.messages.length === 0) {
  throw new Error('No ha llegado ningún correo a ' + EMAIL);
}
const message = json(http.get(mailpit + '/message/' + found.messages[0].ID).body);
const code = /\b\d{6}\b/.exec(message.Text);
if (code === null) {
  throw new Error('El correo no lleva un código de 6 cifras');
}
output.code = code[0];
