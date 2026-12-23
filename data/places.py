"""Builds data/cities.tsv from GeoNames (CC BY 4.0, https://www.geonames.org).

usage: python3 data/places.py allCountries.zip admin1CodesASCII.txt english.tsv native.tsv wiki.txt
english.tsv: unzip -p alternateNamesV2.zip alternateNamesV2.txt | awk -F'\\t' '$3=="en" && $7!="1" && $8!="1" {print $2"\\t"$4"\\t"$5"\\t"$6}'
native.tsv: the same file, languages in SPOKEN below, columns $2 $3 $4 $5
wiki.txt: the same file again, ids ($2) whose "link" is an en.wikipedia page
Keeps towns, plus well-known islands, mountains, lakes, parks and airports,
with regional names and the best-known alternative spellings.
columns: name, country, lat, lon, weight, region, other names (|), kind
"""
import io, os, re, sys, unicodedata, zipfile
KIND = {}
for kind, codes in {"island": "ISL ISLS ATOL", "mountain": "MT MTS PK VLC", "peninsula": "PEN", "cape": "CAPE", "park": "PRK", "lake": "LK LKS", "desert": "DSRT", "canyon": "CNYN", "waterfall": "FLLS", "beach": "BCH", "glacier": "GLCR", "region": "RGN ADM1", "ruins": "ANS RUIN", "rock": "RK", "historic site": "HSTS", "monument": "MNMT", "temple": "TMPL", "palace": "PAL", "castle": "CSTL", "reserve": "RESN RESW", "fjord": "FJD", "bay": "BAY", "airport": "AIRP"}.items():
    for c in codes.split(): KIND[c] = kind
# places whose fame is far bigger than their population
FAMOUS = {"6204696": 200000, "1650535": 4000000}  # Queenstown, New Zealand; Bali, Indonesia
SPOKEN = {"de": "DE AT CH LI", "fr": "FR BE CH LU MC", "it": "IT SM", "es": "ES MX AR CL CO PE UY EC BO CR CU", "pt": "PT BR", "nl": "NL BE", "da": "DK", "sv": "SE", "no": "NO", "nb": "NO", "fi": "FI", "pl": "PL", "cs": "CZ", "tr": "TR", "ko": "KR KP", "ja": "JP", "zh": "CN TW HK MO SG", "zh-CN": "CN", "zh-TW": "TW HK", "zh-Hant": "TW HK MO", "vi": "VN", "id": "ID", "is": "IS", "hu": "HU", "ro": "RO", "hr": "HR"}
# always in, under the name people use, whatever GeoNames makes of them: weight, name, other names
KEEP = {
    "7869837": (400000, "Lombok", ["Lombok Island"]), "1629610": (60000, "Mount Rinjani", ["Rinjani", "Mt Rinjani", "Gunung Rinjani"]),
    "1639691": (60000, "Komodo Island", ["Komodo", "Pulau Komodo"]), "1633365": (20000, "Padar Island", ["Padar", "Pulau Padar"]),
    "6621343": (60000, "Shirakawa-go", ["Shirakawago", "白川郷", "白川乡", "Ogimachi"]),
}
# not in GeoNames; positions are approximate
EXTRA = ["Pink Beach\tID\t-8.602\t119.519\t20000\tKomodo\tPantai Merah|Pink Beach Komodo\tbeach"]
CJK = re.compile(r"^[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]{1,9}$")
def plain(s): return re.sub(r"[’'`.]", "", "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c)).lower()).replace("-", " ").strip()
area = {l.split("\t")[0]: l.split("\t")[1] for l in open(sys.argv[2], encoding="utf8")}
wiki = set(open(sys.argv[5]).read().split())
english = {}
for l in open(sys.argv[3], encoding="utf8"):
    i, n, pref, short = l.rstrip("\n").split("\t")
    if len(n) < 40 and n.isprintable(): english.setdefault(i, []).append((pref != "1", short == "1", n))
native = {}
for l in open(sys.argv[4], encoding="utf8"):
    i, lang, n, pref = l.rstrip("\n").split("\t")
    if len(n) < 28 and n.isprintable() and "|" not in n: native.setdefault(i, []).append((lang, n))
out = []
with zipfile.ZipFile(sys.argv[1]) as z, z.open("allCountries.txt") as raw:
    for line in raw:
        f = line.split(b"\t"); cls, code = f[6], f[7].decode()
        gid = f[0].decode(); county = code == "ADM3" and f[8] == b"CN" # Chinese counties are known by the county's name, not its main town's
        if cls != b"P" and code not in KIND and not county and gid not in KEEP: continue
        n = f[3].count(b",") + 1 if f[3] else 0; pop = int(f[14] or 0)
        if gid in KEEP: kind, weight = KIND.get(code, ""), KEEP[gid][0]
        elif county:
            if pop < 50000: continue
            kind, weight = "county", pop
        elif cls == b"P":
            if code in ("PPLX", "PPLH", "PPLQ", "PPLW"): continue
            if not (pop >= 3000 or code in ("PPLC", "PPLA") or (code == "PPLA2" and pop >= 500) or n >= 26): continue
            kind, weight = "", max(pop, 300 if n < 26 else 2000)
        else:
            known_online = gid in wiki and (code in ("ISL", "ISLS", "VLC", "BCH", "FLLS", "TMPL", "PAL") and n >= 2 or code == "MT" and n >= 6 or code in ("PRK", "RESN") and b"National Park" in f[1])
            if not known_online and n < (12 if code in ("MT", "VAL", "AIRP", "BAY", "CAPE") else 5 if code == "RGN" else 9): continue
            kind, weight = KIND[code], int(10 ** (3.1 + min(n, 80) / 28))
            if known_online and code in ("PRK", "RESN"): weight = max(weight, 20000)
        name, cc = f[1].decode(), f[8].decode()
        if not cc: continue
        if county: name = re.sub(r" (Xian|Shi|Qu|Zizhixian)$", "", name)
        weight = max(weight, FAMOUS.get(f[0].decode(), 0))
        own = [n for lang, n in native.get(f[0].decode(), []) if cc in SPOKEN.get(lang, "").split()]
        # show the English name when the main one is local ("Fujisan" -> "Mount Fuji")
        en = [n for *_, n in sorted(english.get(f[0].decode(), []), key=lambda e: e[:2])]
        pref = [n for p, sh, n in english.get(f[0].decode(), []) if not p]
        local_name = name
        if en and (plain(name) not in map(plain, en) or (pref and plain(name) not in map(plain, pref))): name = en[0]
        if county: name = re.sub(r" (County|City|District)$", "", name)
        if gid in KEEP: name = KEEP[gid][1]; en = KEEP[gid][2] + en
        elif kind == "island": en = en + [re.sub(r"^(Pulau|Isla|Île|Ilha|Isola) | (Island|Islands|Jima|Shima)$", "", name)]
        alts, seen, cjk = [], {plain(name)}, []
        for a in en[:4] + [local_name] + ([n for n in own if not CJK.match(n)][:2] if kind or pop >= 100000 else []):
            if plain(a) not in seen and len(alts) < 6 and "|" not in a: seen.add(plain(a)); alts.append(a)
        known = len(alts)
        room = 0 if kind == "airport" else 4 if kind else 2 if pop >= 200000 else 0
        for a in f[3].decode().split(","):
            if CJK.match(a): cjk.append(a); continue
            if county: continue
            k = plain(a)
            if room and a[:1].isupper() and a.isascii() and not a.isupper() and k not in seen and len(a) < 28 and "'" not in a: seen.add(k); alts.append(a)
            elif kind == "airport" and re.fullmatch("[A-Z]{3}", a): cjk.insert(0, a)
        # prefer ordinary English forms ("Changbai Mountain") over old transliterations
        alts[known:] = sorted(alts[known:], key=lambda a: (not re.search(r"\b(Mount|Mountains?|Islands?|Lake|Park|Cape|Airport|Peninsula)\b", a), "-" in a))
        local = cc in ("CN", "TW", "HK", "MO", "JP", "KR", "KP"); cjk = [a for a in dict.fromkeys(cjk) if len(a) == 3 and a.isascii()] + sorted((n for n in dict.fromkeys(own) if CJK.match(n)), key=len) + sorted(cjk, key=len); cjk = list(dict.fromkeys(cjk))
        cjk = [a for a in cjk if not (a[-1] in "市县區区镇鎮乡町村시군" and a[:-1] in cjk)]
        cjk = cjk[: (3 if kind or pop >= 200000 else 1) if local or kind == "airport" else 2 if kind or pop >= 100000 else 0]
        if gid in KEEP: cjk = [a for a in alts if CJK.match(a)] + cjk; alts = [a for a in alts if not CJK.match(a)]; known = len(alts)
        region = area.get(f"{cc}.{f[10].decode()}", "")
        out.append((weight, "\t".join([name, cc, *(f"{float(x):.{3 if kind or pop > 50000 else 2}f}" for x in f[4:6]), str(weight if weight < 20000 else round(weight, -3)), region if region != name else "", "|".join(cjk + alts[:max(known, room)]), kind])))
# a province named after its main city would only repeat it
big = {(r[1].split("\t")[1], plain(r[1].split("\t")[0])) for r in out if r[1].endswith("\t") and r[0] >= 20000}
out = [r for r in out if not (r[1].endswith(("\tregion", "\tcounty")) and (r[1].split("\t")[1], plain(r[1].split("\t")[0])) in big)]
out += [(0, r) for r in EXTRA]
out.sort(key=lambda r: (r[1].split("\t")[1], r[1].split("\t")[5], r[1]))  # neighbours together: zips smaller
open(os.path.join(os.path.dirname(__file__), "cities.tsv"), "w", encoding="utf8").write("\n".join(r[1] for r in out) + "\n")
print(len(out), "places")
