"""Lee los planos PDF de la carpeta PLANOS del Drive y los pasa a JSON (lib/planos/plantillas.json).

Los planos de Spazio salen todos del mismo generador: A3 apaisado, unidades en mm con el eje y
hacia abajo, textos Helvetica / Helvetica-Bold y trazos en dos grises (cotas finas y piezas).
El JSON guarda cada texto y cada trazo para que la app pueda adaptar un plano a otra medida.

Uso: python3 scripts/planos/extraer.py <indice.json> <salida.json>
  indice.json: [{"id": <id de Drive>, "path": "RATONAS/LUNA/120x80x40.pdf", "file": <pdf local>}]
Necesita qpdf.
"""
import json
import re
import subprocess
import sys

NUM = r"-?[0-9.]+"


def contenido(pdf):
    out = subprocess.run(["qpdf", "--qdf", "--object-streams=disable", pdf, "-"], capture_output=True).stdout
    m = re.search(rb"stream\n(q 2\.834646.*?)\nendstream", out, re.S)
    if not m:
        return None  # hecho con otro programa: sirve para bajarlo tal cual, no como modelo
    return m.group(1).decode("latin-1")


def texto_pdf(s):
    if s.startswith("<"):
        return bytes.fromhex(s[1:-1]).decode("latin-1")
    s = s[1:-1]
    s = s.replace("\\(", "(").replace("\\)", ")").replace("\\\\", "\\")
    return s  # ya es latin-1 (WinAnsi)


def r3(v):
    return round(float(v), 3)


def parsear(c):
    """Recorre el contenido: textos (BT…ET de una línea) y trazos (RG, w, d, m, l, c, h, S)."""
    ops = []
    estilo = {"g": 0.13, "w": 0.25, "d": []}
    segs, pila, cerrado = [], [], False
    for linea in c.split("\n"):
        linea = linea.strip()
        if linea.startswith("BT"):
            m = re.match(rf"BT ({NUM}) {NUM} {NUM} rg /F(\d) ({NUM}) Tf {NUM} {NUM} {NUM} {NUM} ({NUM}) ({NUM}) Tm (\(.*\)|<[0-9a-fA-F]*>) Tj ET$", linea)
            if not m:
                raise ValueError("texto: " + linea)
            g, f, tam, x, y, t = m.groups()
            ops.append({"t": "txt", "g": r3(g), "b": f == "2", "s": r3(tam), "x": r3(x), "y": r3(y), "v": texto_pdf(t)})
            continue
        toks = re.findall(r"\[[^\]]*\]|\S+", linea)
        for tk in toks:
            if tk in ("q", "Q", "cm", "J", "j"):
                pila = []
            elif tk == "RG":
                estilo = {**estilo, "g": r3(pila[0])}; pila = []
            elif tk == "w":
                estilo = {**estilo, "w": r3(pila[-1])}; pila = []
            elif tk == "d":
                estilo = {**estilo, "d": [r3(x) for x in pila[0][1:-1].split()]}; pila = []
            elif tk in ("m", "l", "c"):
                segs.append([tk] + [r3(v) for v in pila]); pila = []
            elif tk == "h":
                cerrado = True
            elif tk == "S":
                ops.append({"t": "path", **estilo, "z": cerrado, "p": segs})
                segs, pila, cerrado = [], [], False
            else:
                pila.append(tk)
    return ops


def medidas(nombre):
    """'120x80x40.pdf' → [120, 80, 40]; '51,5x130' → [51.5, 130]."""
    base = re.sub(r"\.pdf$", "", nombre)
    m = re.match(r"([0-9]+(?:[.,][0-9]+)?)x([0-9]+(?:[.,][0-9]+)?)(?:x([0-9]+(?:[.,][0-9]+)?))?", base)
    if not m:
        return None
    return [float(v.replace(",", ".")) for v in m.groups() if v]


if __name__ == "__main__":
    indice = json.load(open(sys.argv[1]))
    planos = []
    for x in indice:
        partes = x["path"].split("/")
        c = contenido(x["file"])
        ops = parsear(c) if c else None
        if ops is None:
            print("otro formato (solo descarga):", x["path"])
        planos.append({"drive": x["id"], "ruta": x["path"], "carpeta": "/".join(partes[:-1]), "archivo": partes[-1],
                       "medidas": medidas(partes[-1]), "ops": ops})
    json.dump(planos, open(sys.argv[2], "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(planos), "planos")
