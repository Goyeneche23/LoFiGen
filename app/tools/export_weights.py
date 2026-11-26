"""
export_weights.py -- Saca los pesos de los modelos .keras a binarios ligeros para la web app.

NO modifica los modelos: solo abre el .keras (que es un zip), lee model.weights.h5 y escribe
copias en float16 dentro de app/weights/. Se corre UNA vez:

    python app/tools/export_weights.py

Truco: la capa Embedding + el kernel de entrada de la 1ra LSTM se pueden pre-multiplicar,
porque embedding[token] @ kernel1 siempre da lo mismo para cada token. Asi guardamos una
tabla (vocab x 4*units) y el navegador se ahorra esa multiplicacion en cada paso.
"""
import io
import json
import zipfile
from pathlib import Path

import h5py
import numpy as np

ROOT = Path(__file__).resolve().parents[2]          # .../LoFiGen
MODELS = ROOT / "models"
OUT = ROOT / "app" / "weights"


def cargar_pesos(nombre):
    z = zipfile.ZipFile(MODELS / nombre)
    h = h5py.File(io.BytesIO(z.read("model.weights.h5")), "r")
    g = lambda p: np.array(h[p], dtype=np.float32)
    return {
        "emb": g("layers/embedding/vars/0"),
        "k1": g("layers/lstm/cell/vars/0"), "r1": g("layers/lstm/cell/vars/1"), "b1": g("layers/lstm/cell/vars/2"),
        "k2": g("layers/lstm_1/cell/vars/0"), "r2": g("layers/lstm_1/cell/vars/1"), "b2": g("layers/lstm_1/cell/vars/2"),
        "dw": g("layers/dense/vars/0"), "db": g("layers/dense/vars/1"),
    }


def exportar(nombre_keras, salida, extra):
    w = cargar_pesos(nombre_keras)
    tensores = {
        "in1": w["emb"] @ w["k1"] + w["b1"],   # (vocab, 4u): embedding ya proyectado + bias
        "r1": w["r1"],                          # (u, 4u)
        "k2r2": np.concatenate([w["k2"], w["r2"]], axis=0),  # (2u, 4u): entrada [h1, h2_prev]
        "b2": w["b2"],
        "dw": w["dw"], "db": w["db"],
    }
    manifest = {"vocab": int(w["emb"].shape[0]), "units": int(w["r1"].shape[0]), "dtype": "float16",
                "tensors": {}, **extra}
    offset = 0
    with open(OUT / f"{salida}.bin", "wb") as f:
        for k, t in tensores.items():
            t16 = t.astype(np.float16)
            f.write(t16.tobytes())
            manifest["tensors"][k] = {"shape": list(t.shape), "offset": offset}
            offset += t16.size
            err = np.abs(t16.astype(np.float32) - t).max()
            print(f"  {k:5s} {str(t.shape):14s} max error f16={err:.2e}")
    (OUT / f"{salida}.json").write_text(json.dumps(manifest, indent=1))
    print(f"{nombre_keras} -> {salida}.bin ({offset * 2 / 1e6:.1f} MB)")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    exportar("model_final01.keras", "melody", {"source": "model_final01.keras"})
    exportar("model_drums01.keras", "drums", {"source": "model_drums01.keras"})
