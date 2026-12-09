#!/usr/bin/env python3
"""
NachoVuela — precios en EFECTIVO de Google Flights para el viaje planeado.

Smiles da millas; Travelpayouts da efectivo ralo y viejo. Esto trae, día por
día, el pasaje suelto (solo ida) en dólares, con aerolínea, escalas y horarios,
para compararlo contra las millas.

Corre con el venv propio (Python >= 3.10, la librería `flights`):
    engine/.venv-gf/bin/python engine/efectivo.py

Lee el bloque "plan" de engine/config.json y escribe data/efectivo.json.
  - ida:    todos los días de ida.mes (los que ya pasaron se saltean)
  - vuelta: vuelta.fecha ±2 días (o todo vuelta.mes si trae "mes", o del
            vuelta.desde al vuelta.hasta si trae un rango; si está "comprada",
            no se consulta)

Es amable con Google: de a una consulta, pausa al azar de 1,5 a 3 s, pocos
reintentos y tope de tiempo total. Nunca rompe a quien lo llama:
  - sale 0 con lo que consiguió (archivo parcial si se cortó por tiempo);
  - sale != 0 SIN tocar el archivo bueno si no consiguió ningún día.

Valija: la librería ignora el filtro --bags ("not supported by the search-page
transport", verificado 4-dic-2026), así que los precios son los de la tarifa
que muestra Google SIN valija despachada, y "con_valija" queda en false.

Se mantiene autocontenido a propósito: no importa nada del motor de Python 3.9.
"""
import calendar
import datetime as dt
import json
import os
import random
import sys
import tempfile
import time

AQUI = os.path.dirname(os.path.abspath(__file__))
RAIZ = os.path.dirname(AQUI)
CONFIG = os.path.join(AQUI, "config.json")
SALIDA = os.path.join(RAIZ, "data", "efectivo.json")

TZ_AR = dt.timezone(dt.timedelta(hours=-3))   # Argentina no tiene horario de verano
TOPE_SEG = 8 * 60          # tope de pared de toda la corrida
PAUSA = (1.5, 3.0)         # segundos entre consultas, al azar
REINTENTOS = 2             # intentos por fecha (1 reintento)
ESPERA_REINTENTO = 6       # segundos antes de reintentar
FALLAS_SEGUIDAS_MAX = 5    # si fallan tantas seguidas, Google nos está cortando: paramos


def log(msg):
    print("[efectivo] " + msg, flush=True)


def ahora():
    return dt.datetime.now(TZ_AR).replace(microsecond=0)


# ------------------------------------------------------------------
# Qué fechas consultar
# ------------------------------------------------------------------
def dias_del_mes(mes):
    """'2027-05' -> todas las fechas del mes."""
    a, m = (int(x) for x in mes.split("-"))
    n = calendar.monthrange(a, m)[1]
    return [dt.date(a, m, d) for d in range(1, n + 1)]


def fechas_tramo(t):
    """Fechas a consultar de un tramo del plan (ya sin las que pasaron)."""
    if t.get("mes"):
        fechas = dias_del_mes(t["mes"])
    elif t.get("desde") and t.get("hasta"):
        a, b = dt.date.fromisoformat(t["desde"]), dt.date.fromisoformat(t["hasta"])
        fechas = [a + dt.timedelta(days=d) for d in range((b - a).days + 1)]
    elif t.get("fecha"):
        f = dt.date.fromisoformat(t["fecha"])
        fechas = [f + dt.timedelta(days=d) for d in range(-2, 3)]
    else:
        return []
    hoy = ahora().date()
    return [f for f in fechas if f > hoy]


# ------------------------------------------------------------------
# Consulta a Google Flights y armado de cada día
# ------------------------------------------------------------------
def buscar(origen, destino, fecha):
    """Devuelve la lista de itinerarios de la librería (puede ser vacía)."""
    from fli.models import (Airport, FlightSearchFilters, FlightSegment, MaxStops,
                            PassengerInfo, SeatType, SortBy, TripType)
    from fli.search import SearchFlights
    filtros = FlightSearchFilters(
        trip_type=TripType.ONE_WAY,
        passenger_info=PassengerInfo(adults=1),
        flight_segments=[FlightSegment(
            departure_airport=[[Airport[origen], 0]],
            arrival_airport=[[Airport[destino], 0]],
            travel_date=fecha.isoformat())],
        seat_type=SeatType.ECONOMY, stops=MaxStops.ANY, sort_by=SortBy.CHEAPEST)
    return SearchFlights().search(filtros, currency="USD") or []


def cod_aerolinea(leg):
    # La librería usa un enum; el nombre es el código IATA (con "_" delante si
    # empieza con número, ej. _6E).
    return str(leg.airline.name).lstrip("_")


def hhmm(d):
    return d.strftime("%H:%M")


def resumir(it):
    """Un itinerario de la librería -> dict con el formato del JSON."""
    legs = it.legs
    ini, fin = legs[0].departure_datetime, legs[-1].arrival_datetime
    r = {
        "precio": int(round(it.price)),
        "aerolineas": list(dict.fromkeys(cod_aerolinea(l) for l in legs)),
        "escalas": int(it.stops),
        "duracion_min": int(it.duration),
        "sale": hhmm(ini),
        "llega": hhmm(fin),
        "vuelos": [cod_aerolinea(l) + str(l.flight_number) for l in legs],
    }
    dias = (fin.date() - ini.date()).days
    if dias > 0:
        r["llega_dia"] = "+%d" % dias
    return r


def armar_dia(itinerarios):
    """Del listado de Google saca el más barato, el directo más barato y los directos."""
    validos = [i for i in itinerarios if i.price is not None and i.legs]
    if not validos:
        return None
    # Más barato; a igual precio, el de menos escalas y después el más corto.
    validos.sort(key=lambda i: (i.price, i.stops, i.duration))
    todos = [resumir(i) for i in validos]
    directos = [r for r in todos if r["escalas"] == 0]
    vistos, lista = set(), []
    for r in directos:
        clave = tuple(r["vuelos"])
        if clave in vistos:
            continue
        vistos.add(clave)
        d = {"aerolinea": r["aerolineas"][0], "vuelo": r["vuelos"][0],
             "precio": r["precio"], "sale": r["sale"], "llega": r["llega"]}
        if "llega_dia" in r:
            d["llega_dia"] = r["llega_dia"]
        lista.append(d)
    return {
        "consultado": ahora().isoformat(),
        "mas_barato": todos[0],
        "directo": directos[0] if directos else None,
        "directos": lista,
    }


# ------------------------------------------------------------------
# Archivo de salida
# ------------------------------------------------------------------
def leer_previo():
    """Días de la corrida anterior, para no perderlos si esta se corta."""
    try:
        with open(SALIDA, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def escribir_atomico(datos):
    os.makedirs(os.path.dirname(SALIDA), exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=os.path.dirname(SALIDA), prefix=".efectivo.", suffix=".tmp")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(datos, f, ensure_ascii=False, indent=1)
            f.write("\n")
        os.replace(tmp, SALIDA)
    except Exception:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def main():
    inicio = time.time()
    try:
        with open(CONFIG, encoding="utf-8") as f:
            plan = json.load(f).get("plan")
    except Exception as e:
        log("No pude leer config.json: %s" % e)
        return 2
    if not plan or not plan.get("ida"):
        log("No hay bloque 'plan' con ida en config.json: nada que consultar.")
        return 0

    tramos_plan = [("ida", plan["ida"])]
    # Si la vuelta ya está comprada no hace falta seguir mirándole el precio.
    if plan.get("vuelta") and not plan["vuelta"].get("comprada"):
        tramos_plan.append(("vuelta", plan["vuelta"]))

    previo = leer_previo()
    previos = {t.get("id"): t for t in previo.get("tramos", [])}
    hoy = ahora().date().isoformat()

    # Arrancamos con lo que ya había (solo fechas futuras y del mismo trayecto):
    # si una fecha falla hoy, se queda el dato de la corrida anterior con su
    # "consultado" viejo en vez de desaparecer.
    resultado = {}
    for tid, t in tramos_plan:
        p = previos.get(tid) or {}
        mismo = p.get("origen") == t["origen"] and p.get("destino") == t["destino"]
        resultado[tid] = {k: v for k, v in (p.get("dias") or {}).items() if mismo and k > hoy}

    # La vuelta primero: son pocas fechas y es lo que más pesa si el tiempo no alcanza.
    cola = []
    for tid, t in sorted(tramos_plan, key=lambda x: x[0] != "vuelta"):
        for f in fechas_tramo(t):
            cola.append((tid, t, f))
    log("%d fechas para consultar (tope %d min)." % (len(cola), TOPE_SEG // 60))

    nuevos = fallas = seguidas = vacios = 0
    cortado = ""
    for n, (tid, t, f) in enumerate(cola):
        if time.time() - inicio > TOPE_SEG:
            cortado = "tope de tiempo"
            break
        if seguidas >= FALLAS_SEGUIDAS_MAX:
            cortado = "%d fallas seguidas (¿Google nos está frenando?)" % seguidas
            break
        if n:
            time.sleep(random.uniform(*PAUSA))
        its, error = None, None
        for intento in range(1, REINTENTOS + 1):
            try:
                its = buscar(t["origen"], t["destino"], f)
                error = None
                break
            except Exception as e:  # la librería levanta varios tipos de error
                error = "%s: %s" % (type(e).__name__, e)
                if intento < REINTENTOS:
                    time.sleep(ESPERA_REINTENTO)
        if error:
            fallas += 1
            seguidas += 1
            log("%s %s FALLÓ (%s)" % (tid, f, error[:120]))
            continue
        seguidas = 0
        dia = armar_dia(its)
        if dia is None:
            vacios += 1
            resultado[tid].pop(f.isoformat(), None)  # hoy no hay vuelos: el dato viejo ya no vale
            log("%s %s sin vuelos" % (tid, f))
            continue
        resultado[tid][f.isoformat()] = dia
        nuevos += 1
        d = dia["directo"]
        log("%s %s  más barato USD %d (%s, %d esc)%s" % (
            tid, f, dia["mas_barato"]["precio"], "+".join(dia["mas_barato"]["aerolineas"]),
            dia["mas_barato"]["escalas"],
            ("  directo USD %d (%s)" % (d["precio"], d["aerolineas"][0])) if d else "  sin directo"))

    if cortado:
        log("⚠ Corté antes de terminar: %s. Guardo lo que hay." % cortado)
    if nuevos == 0 and vacios == 0:
        log("No conseguí ningún día: no toco el archivo que ya había.")
        return 1

    salida = {
        "generado": ahora().isoformat(),
        "fuente": "Google Flights",
        "moneda": "USD",
        "por_persona": True,
        "con_valija": False,
        "plan": plan.get("nombre", ""),
        "tramos": [{"id": tid, "origen": t["origen"], "destino": t["destino"],
                    "dias": dict(sorted(resultado[tid].items()))}
                   for tid, t in tramos_plan],
    }
    escribir_atomico(salida)
    log("✓ %s: %d días nuevos, %d sin vuelos, %d fallas, %d s." % (
        os.path.relpath(SALIDA, RAIZ), nuevos, vacios, fallas, time.time() - inicio))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        sys.exit(130)
    except Exception as e:  # nunca romper al que nos llama con un traceback
        log("Error inesperado: %s: %s" % (type(e).__name__, e))
        sys.exit(1)
