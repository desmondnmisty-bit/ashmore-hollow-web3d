#!/usr/bin/env python3
"""Converts the Godot Dialogue Manager villager cues we ship (dialogue/ashmore_villagers.dialogue)
into data/dialogue.json for the web build. Only unconditional options are kept; `if flag(X) ... else`
blocks keep the first-time (else) branch, and the once-per-day reward is recorded as effects.once."""
import json, re, sys
SRC, OUT = sys.argv[1], sys.argv[2]
MERGE = {"flower": "flower_menu"}
KEEP = ["flower","five","fin","heart","self","nick","keisha","rara","kelly","autumn","des","townsfolk","shopkeeper","guard"]
cues, cur, opt = {}, None, None
lines = open(SRC, encoding="utf-8").read().splitlines()
def indent(l): return len(l) - len(l.lstrip("\t"))
i = 0
skip_depth = None  # indent of a skipped block
branch = {}        # indent -> state for if/else
while i < len(lines):
    raw = lines[i]; i += 1
    if not raw.strip() or raw.lstrip().startswith("#"): continue
    ind = indent(raw); t = raw.strip()
    if t.startswith("~ "):
        cur = t[2:].strip(); cues[cur] = {"greeting": [], "options": []}; opt = None; skip_depth = None; branch = {}; continue
    if cur is None: continue
    if skip_depth is not None:
        if ind > skip_depth: continue
        skip_depth = None
    if t.startswith("- "):
        m = re.match(r"- (.*?)(\s*\[if (.*?) /\])?$", t)
        text, cond = m.group(1), m.group(3)
        if cond: opt = None; skip_depth = ind; continue  # conditional option: skipped
        opt = {"text": text, "lines": [], "effects": {}}; cues[cur]["options"].append(opt); branch = {}; continue
    if t.startswith("=>"): continue
    target = opt["lines"] if opt else cues[cur]["greeting"]
    m = re.match(r"if (not )?flag\((.*?)\)", t)
    if m:
        neg = bool(m.group(1)); key = re.match(r'"([^"]*)"', m.group(2).strip()).group(1).rstrip("_") if m.group(2).strip().startswith('"') else m.group(2)
        branch[ind] = {"neg": neg, "key": key}
        if opt is not None:
            opt["effects"].setdefault("once", key)
        # if flag(): the 'set' branch is the repeat message (taken when already done), else = first time
        if neg: # `if not flag` -> body is the first-time branch: keep
            continue
        skip_depth = ind  # `if flag` body is the repeat branch -> skip; else branch is kept
        # record repeat line for flavour
        j = i
        while j < len(lines) and (not lines[j].strip() or indent(lines[j]) > ind):
            mm = re.match(r"\s*(\w+): (.*)", lines[j])
            if mm and opt is not None: opt["effects"]["repeat"] = f"{mm.group(1)}: {mm.group(2)}"; break
            j += 1
        continue
    if t.startswith("if ") or t.startswith("elif "):
        skip_depth = ind; continue  # other conditionals (mood, day<3, ...): take the else path
    if t == "else":
        continue
    if t.startswith("do "):
        m = re.match(r"do (\w+)\((.*)\)", t)
        if m and opt is not None:
            fn, arg = m.group(1), m.group(2)
            if fn in ("cheer","feed","rest","earn"): opt["effects"][fn] = float(arg)
            elif fn == "harmony":
                n, _, why = arg.partition(","); opt["effects"]["harmony"] = [float(n), why.strip().strip('"')]
        continue
    t2 = t[2:].strip() if t.startswith("% ") else t
    m = re.match(r"([\w{}]+): (.*)", t2)
    if m:
        item = {"who": m.group(1), "text": m.group(2)}
        if t.startswith("% "):
            if target and target[-1].get("variants") is not None: target[-1]["variants"].append(item)
            else: target.append({"variants": [item]})
        else: target.append(item)
for a, b in MERGE.items():
    if b in cues: cues[a]["options"] += cues[b]["options"]
out = {k: cues[k] for k in KEEP if k in cues}
json.dump(out, open(OUT, "w"), indent=1, ensure_ascii=False)
print({k: (len(v["greeting"]), len(v["options"])) for k, v in out.items()})
