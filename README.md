# LoFiGen

Generador de lo-fi hip hop con dos redes LSTM: una compone la melodía y otra la batería.

Este proyecto fue hecho en Google Drive: los notebooks se corrieron en Google Colab, y ahí viven el dataset y los modelos grandes. Aquí está solo lo necesario para verlo y usarlo.

**Pruébalo:** https://goyeneche23.github.io/LoFiGen/

La app corre las redes directo en tu navegador, sin servidor. Para abrirla en local, ejecuta `app/iniciar.bat` (o `python -m http.server` dentro de `app/`).

- `NoteBook/`: los notebooks de Colab (conversión de batería, melodía, batería, integración y render).
- `app/`: la página web.
- `generated/`: algunos MIDIs de ejemplo.

Hecho por Juan José Goyeneche.
