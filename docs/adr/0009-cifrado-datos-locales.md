# 0009 · Cifrado de los datos locales: SQLCipher con clave en SecureStore

- **Estado**: Aceptada
- **Fecha**: 2026-11-28
- **Tarea relacionada**: T0.13 (desbloquea T6.2 y T6.7)

## Contexto

La base SQLite local (ADR 0002) guarda la outbox (registros del cliente aún sin sincronizar) y la caché de lectura
de TanStack Query: datos de salud (RGPD art. 9). El plan (§3.5 y §7.2) pedía SQLCipher "si el spike lo permite" y,
si no, cifrar campos del blob con una clave en `expo-secure-store`. El spike midió `expo-sqlite` con SQLCipher en un
dev client de EAS (build `af243f1a`, commit `7d40ee6`) en un POCO X4 Pro 5G (Android 13, arm64).

Lo que dice la documentación de Expo SDK 58 y se tuvo en cuenta:

- SQLCipher se activa con la opción `useSQLCipher` del plugin de `expo-sqlite` y exige recompilar; no funciona en
  Expo Go.
- **`PRAGMA key` no falla si el binario no lleva SQLCipher**: la base se guardaría sin cifrar sin ningún error. La
  forma documentada de comprobarlo es `PRAGMA cipher_version`, que solo devuelve fila con SQLCipher.
- `getRandomBytes` (síncrona) cae a `Math.random` en ciertos entornos de depuración; `getRandomBytesAsync` no.
- En Android, `expo-secure-store` guarda los valores en `SharedPreferences` cifrados con el Keystore, y se pierden al
  desinstalar. El plugin excluye SecureStore de las copias de seguridad automáticas.

## Decisión

1. **SQLCipher vía `expo-sqlite`** (plugin con `useSQLCipher: true` en `app.json`, ya aplicado). Toda la base local
   (outbox y caché) va cifrada; no hace falta cifrar campos aparte.
2. **Clave en bruto de 256 bits**: 32 bytes de `getRandomBytesAsync(32)` (nunca la variante síncrona), en hexadecimal,
   guardados en `expo-secure-store`, y aplicados con `PRAGMA key = "x'<64 hex>'"`. No se usa frase de paso (ver
   alternativas). Una clave por base de datos de usuario (`evocoach.dbkey.<userId>`; SecureStore admite letras,
   números, `.`, `-` y `_`), para poder borrarla junto con la base.
3. **Apertura que falla cerrado**: abrir, comprobar que `PRAGMA cipher_version` devuelve fila (si no, no se escribe
   nada), aplicar la clave y lanzar una consulta (`SELECT count(*) FROM sqlite_master`) que la valide.
4. **Clave perdida o ilegible** (la base no abre con la clave guardada: `Error code 26: file is not a database`, o falta
   la clave pero existe el fichero): se borra la base y se recrea. La base solo contiene caché y escrituras sin
   sincronizar; estas últimas se pierden, así que la interfaz debe avisar (T6.10).
5. **La clave se lee una vez por sesión** y se mantiene en memoria (cada lectura de SecureStore cuesta ~35 ms).
6. Al desvincular sin sincronizar, cerrar sesión descartando pendientes o borrar la cuenta: se borran la base y su
   clave. Esto es diseño, no se ha medido.

## Mediciones

Dev client servido por Metro (JS en modo depuración). Medianas de 3 rondas; la columna "en bruto" es la que se
adopta. Datos sintéticos.

| Medida                                       | Sin cifrar | Clave en bruto | Frase de paso |
| -------------------------------------------- | ---------: | -------------: | ------------: |
| Apertura en frío (abrir + clave + consulta)  |    4,3 ms  |        9,4 ms  |     245,9 ms  |
| 200 inserciones sueltas (autocommit, WAL)    |    916 ms  |       1221 ms  |       827 ms  |
| 5.000 inserciones en una transacción         |  11.704 ms |     12.988 ms  |    11.652 ms  |
| Leer 5.200 filas                             |    192 ms  |        171 ms  |       168 ms  |
| 500 consultas por clave primaria             |   1713 ms  |       1584 ms  |      1770 ms  |
| Escribir un blob de 2 MB (caché de Query)    |     91 ms  |        124 ms  |       140 ms  |
| Leer un blob de 2 MB                         |     29 ms  |         36 ms  |        30 ms  |

Otros datos:

- SQLCipher 4.17.0 community, `kdf_iter` 256.000, página de 4.096 bytes. WAL activo en las tres variantes.
- Clave: `getRandomBytesAsync(32)` 0,2–0,3 ms; `AESEncryptionKey.generate()` 9–10 ms. SecureStore: escribir
  46–103 ms, leer 28–42 ms de mediana (máximo 55 ms).
- **Cifrado efectivo**: reabrir sin clave, con clave aleatoria, o con la clave en bruto usada como frase de paso falla
  con `Error code 26: file is not a database`. En disco (`run-as`), la base sin cifrar empieza por `SQLite format 3` y
  contiene el texto sintético; las cifradas tienen cabecera aleatoria y no lo contienen.
- **Persistencia**: tras `am force-stop` (proceso muerto) la clave se lee de SecureStore y la base se reabre con sus
  datos. Con la clave borrada, la base antigua no abre y recrearla tarda 55 ms.
- El APK de desarrollo (todas las ABI) pasa de 283,2 MB a 309,2 MB (+25,9 MB, +9 %).

Lectura: la clave en bruto cuesta ~5 ms más por apertura que sin cifrar. La frase de paso añade ~240 ms por el KDF.
Las operaciones por fila no se distinguen del ruido (±15 %). El blob de 2 MB tarda un 36 % más en escribirse, ~33 ms.

## Alternativas descartadas

| Opción                                                   | Por qué no                                                                                                          |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Frase de paso (`PRAGMA key = '…'`)                       | 246 ms por apertura frente a 9 ms. La clave ya es aleatoria de 256 bits: no necesita derivación.                    |
| Sin SQLCipher y cifrado de campos con AES-GCM            | Más código propio y deja índices y metadatos en claro. SQLCipher funciona en el dispositivo real a bajo coste.       |
| SQLite sin cifrar                                        | El plan (§7.2) exige cifrado local de datos de salud y aquí cuesta ~5 ms por apertura.                               |
| Otras librerías de SQLite o almacenes (op-sqlite, MMKV…) | No evaluadas: `expo-sqlite` con SQLCipher cumple y evita otra dependencia nativa (plan §3.1).                        |

## Consecuencias

- T6.2 implementa la apertura de la decisión 3 como único punto de entrada a la base. Como Jest no ejecuta código
  nativo, se comprueba en dispositivo (Maestro) y con la aserción en tiempo de ejecución.
- Los números absolutos son pesimistas. Cada `runAsync` costó ~2,3 ms incluso sin cifrar (5.000 inserciones: 11,7 s),
  así que T6.2 debe medir en un build `preview` y probar escrituras por lotes (`execAsync` o sentencias preparadas, no
  medidas aquí) antes de dar por buenos los presupuestos de §8.1.
- La caché de Query persistida (T6.7) queda bajo el mismo cifrado, pero en SU propio fichero (`evocoach-cache.<id>.db`) y con su propia
  clave (`evocoach.dbkey.cache.<id>`), no como una tabla de la base de la cola: es desechable (si la clave se pierde se empieza otra sin
  avisar) y no debe poner en riesgo la cola. Con el _throttle_ de 1 s del plan, ~124 ms por escritura de 2 MB es asumible
  (ADR 0002, «Actualización (T6.7)»).
- Si la clave falta o queda invalidada (SecureStore devuelve `null` en ambos casos), se pierden las escrituras sin
  sincronizar. Se acepta porque la base es caché más cola de reintento.
- Android: el APK crece ~26 MB en el dev client. No se midió el tamaño del AAB por ABI.

## No verificado

- **iOS**: la documentación indica que SQLCipher está soportado; no se ha probado (M12).
- **Build de publicación**: todo se midió en el dev client con JS en depuración.
- **`-wal` y `-shm` con la base abierta**: tras cerrar no queda `-wal` en disco; no se inspeccionó su contenido en caliente.
- **Rotación de clave** (`PRAGMA rekey`), bloqueo biométrico de la clave (`requireAuthentication`) y restauración de
  copias de seguridad.
- **Amenazas**: la clave en el Keystore protege frente a copiar el fichero; no frente a un dispositivo con root o código
  ejecutándose dentro de la app.

El arnés de medición (`src/core/offline/spike/` y la ruta `/spike-sqlite`) es desechable y no se fusiona; su código
queda en el commit `93d1f04` del historial del PR de T0.13.

## Actualización (T6.2): cómo quedó la apertura

Implementada en `src/core/offline/encrypted-database.ts` (la lógica, sin módulos nativos) y `native.ts` (el cableado con Expo). Lo que
añade o precisa a las decisiones de arriba:

- **No se usa `withExclusiveTransactionAsync`.** Abre OTRA conexión a la misma base y esa no recibiría `PRAGMA key`; las transacciones
  van en la única conexión (`withTransactionAsync`) y el repositorio serializa sus operaciones.
- **`deleteDatabaseAsync` falla con la base abierta y si no existe** (`Database '…' not found`): se cierra siempre antes de borrar y
  «no existe» se tolera; cualquier otro fallo se propaga y NO se borra la clave (si no, la base quedaría ilegible).
- **Un fallo al leer la clave de SecureStore (Keystore no disponible) o al abrir NO borra nada**: solo se recrea cuando la clave falta,
  no tiene el formato (64 hexadecimales en minúscula) o no abre el fichero (`file is not a database`).
- **Dos puntos de la decisión 3 se afinaron**: `PRAGMA journal_mode = WAL` se fija después de la clave, y en el SQL de la clave solo
  entra una cadena de 64 hexadecimales (la comprobada al leerla o la recién generada).
- **`keychainAccessible: WHEN_UNLOCKED_THIS_DEVICE_ONLY`** para la clave, como la sesión de Supabase (no hay sincronización en segundo plano).
- **Sigue sin medirse** el coste de las escrituras por lotes en un dispositivo, y el comportamiento real de SQLCipher y SecureStore con
  este código (solo se probó con simulaciones y con el spike de T0.13).
