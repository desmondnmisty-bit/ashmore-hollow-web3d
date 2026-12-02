#!/usr/bin/env python3
"""Adds the 'macy' (displayed as Racy) cue from data/dialogue/v002/macy.json `start` node to public/data/dialogue.json.
Kapone (capone) has NO cue on purpose: he is silent."""
import json, sys
V2, OUT = sys.argv[1], sys.argv[2]
d = json.load(open(V2)); nodes = {n["id"]: n for n in d["nodes"]}
s = nodes["start"]
cue = {"greeting": [{"who": "Macy", "text": s["line"]}], "options": []}
for c in s["choices"]:
    n = nodes[c["next"]]
    cue["options"].append({"text": c["text"], "lines": [{"who": "Macy", "text": n["line"]}], "effects": {}})
cues = json.load(open(OUT)); cues["macy"] = cue
json.dump(cues, open(OUT, "w"), indent=1, ensure_ascii=False)
