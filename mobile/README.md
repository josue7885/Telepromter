# LiveVoz V15 Android

App Android V15 con tres modos: **usar sin servidor** funciona de forma autónoma con biblioteca, setlists, esquema de evento, ensayo, teleprompter y transposición; **Anfitrión** inicia Stage Network en el teléfono; **Conectar** se une como músico o cantante. La sincronización de servidor es opcional.

## Requisitos

- Node.js 20 o posterior.
- Android Studio y Android SDK instalados.
- JDK que incluye Android Studio.

En Android Studio SDK Manager, instala **Android 16 (API 36)** en SDK Platforms. El proyecto V15 compila con `compileSdk` 36 y `targetSdk` 35.

## Crear el proyecto Android

Abre PowerShell en esta carpeta (`mobile`) y ejecuta:

```powershell
npm install
npm run android:add
npm run android:open
```

Android Studio abre el proyecto generado. Selecciona **Build > Build APK(s)**. El APK debug se guarda en `mobile/android/app/build/outputs/apk/debug/app-debug.apk`.

Los instaladores de PC y el APK para teléfono/tableta se publicarán en [Releases de LiveVoz](https://github.com/josue7885/Telepromter/releases/latest).

## Usar sin servidor

Pulsa **Usar sin servidor** al abrir la aplicación. Importa desde la carpeta móvil el respaldo JSON exportado desde LiveVoz V15 o crea canciones directamente. La biblioteca, los setlists y el progreso quedan guardados en el teléfono.

El modo independiente incluye búsqueda, editor de canciones, letra completa, transposición, navegación por líneas y canciones, señales de coro/final, creación y orden de setlists, ensayo, plantillas de misa/servicio/concierto/boda, asignación de canciones al programa, control de duraciones, vista de esquema a pantalla completa y respaldo/importación. Elige la vista de músico (letra y acordes), cantante (solo letra) o mixta (letra y acordes). No necesita PIN, Wi-Fi, servidor local ni conexión a Internet después de instalar la app.

## Conectar

Pulsa **Hospedar desde este teléfono** para iniciar Stage Network. Importa una biblioteca JSON exportada desde LiveVoz V15; después usa el QR/PIN para conectar otros teléfonos. También puedes iniciar Stage Network en otra PC y usar **Conectar al escenario** con su IP y PIN.

El anfitrión conserva una notificación foreground y un wakelock mientras el concierto está activo. Mantén el teléfono en la misma red Wi-Fi que los músicos; el hotspot del teléfono también puede servir si el operador y los músicos se conectan a él.

La conexión V15 usa WebSocket sin TLS (`ws://`) en la red local. Android permite mixed content dentro de esta app para conectar con el host local; limita el servidor a una red confiable y no compartas el PIN en una red pública.

## Sincronizar cambios

Después de cambiar archivos web o la pantalla móvil:

```powershell
npm run android:sync
npm run android:open
```
