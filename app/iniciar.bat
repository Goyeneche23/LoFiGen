@echo off
REM Abre LoFiGen en el navegador con un servidor local (los navegadores no dejan cargar los modelos desde file://)
cd /d "%~dp0"
start "" http://localhost:8000
python -m http.server 8000
