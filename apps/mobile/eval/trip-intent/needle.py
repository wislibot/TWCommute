"""Needle 3 on the same 100 requests, as it comes (no fine-tuning). Prints prediction lines.
   CACTUS_TELEMETRY=0 <venv>/bin/python -I needle.py > needle.jsonl
Two tools, written to the Needle tool-design guide; a request neither serves is refused -> "other"."""
import json, pathlib, sys, time
import cactus

PLACE = "a stop, station or place name, copied as said"
TOOLS = [
    {
        "name": "plan_trip",
        "description": "Plan a public transport trip to a place, optionally from a place, through stops on the way, at a time.",
        "parameters": {
            "type": "object",
            "properties": {
                "to": {"type": "string", "description": "the destination: the place after 'to' or 'go to'; " + PLACE},
                "from": {"type": "string", "description": "the start: the place after 'from'; " + PLACE},
                "vias": {
                    "type": "array",
                    "description": "places visited on the way before the destination, in order",
                    "items": {
                        "type": "object",
                        "properties": {
                            "place": {"type": "string", "description": PLACE},
                            "stay_minutes": {"type": "integer", "description": "how long the rider stays there, in minutes"},
                        },
                        "required": ["place"],
                    },
                },
                "time": {"type": "string", "description": "the time said, as HH:MM 24-hour"},
                "tomorrow": {"type": "boolean", "description": "true when the rider says tomorrow"},
                "arrive_by": {"type": "boolean", "description": "true when the time is when to arrive (by, before), not when to leave"},
            },
            "required": ["to"],
        },
    },
    {
        "name": "next_departures",
        "description": "When the next bus or train comes, at a stop or near the rider, optionally for one route number.",
        "parameters": {
            "type": "object",
            "properties": {
                "stop": {"type": "string", "description": "the stop or station; " + PLACE},
                "route": {"type": "string", "description": "the bus route number"},
            },
        },
    },
]

here = pathlib.Path(__file__).parent
rows = [json.loads(l) for l in (here / "requests.jsonl").read_text().splitlines() if l.strip()]
agent = cactus.Cactus(tools=TOOLS, system="date: 2026-11-16 Mon 10:00; device: phone")
for r in rows:
    agent.reset()
    t0 = time.perf_counter()
    try:
        out = agent.complete(r["text"])
    except Exception as e:  # keep going; a failure scores as wrong
        print(f"#{r['id']} error: {e}", file=sys.stderr)
        out = {}
    ms = (time.perf_counter() - t0) * 1000
    # Only confident calls; using its held-back guesses too scored worse on the dev half (8% vs 18%).
    calls = out.get("function_calls") or []
    pred = {"intent": "other"}
    if calls:
        name, a = calls[0]["name"], calls[0].get("arguments") or {}
        if name == "plan_trip":
            pred = {
                "intent": "trip",
                "to": a.get("to"),
                "from": a.get("from"),
                "vias": [{"place": v.get("place"), "stay": v.get("stay_minutes")} for v in a.get("vias") or []],
                "time": a.get("time"),
                "tomorrow": bool(a.get("tomorrow")),
                "arrive_by": bool(a.get("arrive_by")),
            }
        else:
            pred = {"intent": "departures", "stop": a.get("stop"), "route": a.get("route")}
    print(json.dumps({"id": r["id"], "pred": pred, "ms": ms, "raw": calls}, ensure_ascii=False), flush=True)
