# NEXUS — activación segura en pruebas (sin tocar producción)

El código del servidor autoritativo y la interfaz segura ya están preparados en `Nexus_pruebas`. Los tests locales de seguridad utilizan Firebase Authentication real y Cloudflare Durable Objects local; **no equivalen a un despliegue externo**.

## Único paso externo: conectar una cuenta Cloudflare

1. Crear o utilizar una cuenta Cloudflare compatible con Workers y Durable Objects (plan gratuito sujeto a cuotas). Habilitar el subdominio `workers.dev` de la cuenta.
2. Obtener el **Account ID** y crear un token de API limitado a desplegar Workers de esa cuenta. Nunca pegar el token en el código ni enviarlo por el chat.
3. En **JMRB92/Nexus_pruebas → Settings → Secrets and variables → Actions → Secrets**, guardar `CLOUDFLARE_API_TOKEN` y `CLOUDFLARE_ACCOUNT_ID`. Si se emplea el entorno `nexus-staging`, configurar allí los secretos correspondientes.
4. En **Actions**, ejecutar manualmente **«Desplegar servidor seguro NEXUS — SOLO pruebas (manual)»**. El flujo valida las cartas, despliega `nexus-authority-pruebas`, comprueba CORS y que las llamadas sin identidad devuelven 401.
5. El flujo intenta guardar la URL HTTPS como variable pública `NEXUS_AUTHORITY_URL` y lanzar Pages. Si el token de GitHub no tiene permiso, crear manualmente esa variable (no es secreta), y ejecutar **«Publicar NEXUS en pruebas»**. Pages comprueba que el Worker responde antes de publicar la URL.

## Criterios para dar el juego por seguro

- Acceso a `https://jmrb92.github.io/Nexus_pruebas/` con `authority-config.js` apuntando al Worker real.
- Dos navegadores reales pueden crear, entrar y jugar; una tercera sesión no puede leer nombres, manos ni mazo ni alterar puntuaciones.
- La interfaz nueva no utiliza las rutas `/salas` del Realtime Database; solo utiliza Firebase Authentication para identidad.
- **No publicar `JMRB92/NEXUS` ni cambiar las reglas actuales del Firebase compartido** hasta completar la migración y obtener autorización expresa. Aplicar reglas restrictivas de RTDB ahora rompería las salas de la versión antigua y quizá a sus usuarios. El informe de auditoría del Firebase heredado debe seguir considerándose bloqueante para producción.

Si el Worker está configurado y deja de responder, la interfaz segura no regresa al motor antiguo. Sin URL configurada, el sitio de pruebas conserva temporalmente la versión heredada: **no declararla segura**.
