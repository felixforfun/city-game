#!/usr/bin/env python3
"""Author slice businesses: fictional shop names anchored to real
in-slice POIs. Names are invented (Bavarian-Swabian flavoured) and checked
against the kit's osm_names_to_avoid + tools/data/brands.txt (R3)."""
import json
import re
import sys

# (category, count, [candidate names]) — names invented, plausible for the region
CATALOG = {
    'bakery': ['Backhus Sunnegassa', 'Kornkammer am Marktplatz', 'Breznwinkl', 'Studenmühler Backstube'],
    'cafe': ['Café Rainleite', 'Kaffeemühle am Schrannenplatz', 'Espresso Bar Lindenhof', 'Café Segelwind', 'Mokkastüberle'],
    'restaurant': ['Wirtshaus Zum Fischersteig', 'Gasthaus Rebleuten', 'Stube am Hegeschow', 'Wirtshaus Inselwirt', 'Gasthof Zur Alten Zollhaus'],
    'clothes': ['Trachtenmode Angermarre', 'Stoff & Schnitt', 'Lodenlädel', 'Modehaus Schanzengasse'],
    'books': ['Buchladen zur Alten Bank', 'Seitenwind Buchhandlung'],
    'gift': ['Schnick Schnack Ladenle', 'Andenkewinkl'],
    'ice_cream': ['Gelateria Lagune', 'Eisvogel am Hafen'],
    'pub': ['Wirtshaus Zum Durstigen Schwalbe', 'Bräustüberl Unterm Turm'],
    'fast_food': ['Wurschtbaron', 'Fischbrötchen-Stüble'],
    'shoes': ['Schuhhaus Wandelbar'],
    'supermarket': ['Dorfladen Inselkorb'],
    'tea': ['Teehaus Blütenstaub'],
    'hairdresser': ['Salon Scherenschnitt'],
    'antiques': ['Antike & Kuriositätenkammer'],
    'florist': ['Blütenwerk'],
    'jewelry': ['Goldanker'],
    'toys': ['Spielizeugkammer'],
    'chemist': ['Apothekenladen St. Georg'],
    'bicycle': ['Radlwerkstatt'],
    'photo': ['Blende 8'],
}

def main() -> int:
    if len(sys.argv) < 2:
        print('usage: author_businesses.py <city>', file=sys.stderr)
        return 2
    city = sys.argv[1]
    kit = f'cities/{city}/research/content-kit.json'
    out = f'cities/{city}/content/businesses.json'
    k = json.load(open(kit))
    osm_names = {n.casefold() for n in k['osm_names_to_avoid']}
    brands = {l.strip().casefold() for l in open('tools/data/brands.txt') if l.strip()}
    pois = {p['id']: p for p in k['pois'] if p['name']}

    entries, used_names = [], set()
    for cat, names in CATALOG.items():
        cands = sorted((p for p in pois.values() if p['category'] == cat),
                       key=lambda p: p['id'])
        for i, name in enumerate(names[:len(cands)]):
            key = name.casefold()
            if key in osm_names or key in brands or key in used_names:
                print(f'skip collision: {name}', file=sys.stderr)
                continue
            poi = cands[i]
            entries.append({
                'poi': poi['id'],
                'name': name,
                'category': cat,
                'sign_style': 'painted_board',
                'fictional': True,
                'notes': (f"Fictional sign on OSM {poi['osm']} ({cat}, "
                          f"real name {poi['name']!r}) at frame "
                          f"[{poi['pos'][0]}, {poi['pos'][1]}]."),
            })
            used_names.add(key)

    json.dump({'businesses': entries}, open(out, 'w'), ensure_ascii=False, indent=2)
    open(out, 'a').write('\n')
    print(f'wrote {len(entries)} businesses')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
