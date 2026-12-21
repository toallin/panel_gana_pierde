# panel_gana_pierde
panaderia 

## Archivos principales

- `bomba.html`: estructura del panel y del widget para OBS.
- `bomba.css`: estilos del panel y del widget.
- `bomba.js`: lógica del panel y del widget; se carga después de Supabase y `supabase-config.js`.

Mantén estos archivos en la misma carpeta al publicar la página.

## Paneles

- La barra de navegación cambia entre `bomba.html` (Control de panes) y `pro-players.html` (Players); ambos usan la sesión de Bomba.
- `pro-players.html`: panel separado y vista OBS con `?view=widget`.
- `pro-players.css`: estilos del panel y la vista OBS.
- `pro-players.js`: lectura, guardado y sincronización en tiempo real con Supabase.
- `pro-players-supabase.sql`: tabla, políticas RLS y publicación Realtime que hay que configurar en Supabase.

La vista OBS puede leer la lista sin iniciar sesión; para editarla se requiere una sesión autenticada. La tabla `pro_players_state` se mantiene separada de `panel_estado`.
