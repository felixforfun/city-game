"""Thin state adapters for German LoD2 and DGM1 portals (A1.3).

plan()+licence() only per the card; fetch() requires a manual download until
each portal is automated (A1.4+). Exact attribution wording must be verified
on the product page at download time (foundations/03-data-sources.md).
"""

from __future__ import annotations

from pathlib import Path

from .base import Item, LicenceInfo, ManualDownloadNeeded

DE_COORD = "EPSG:25832 (EPSG:25833 for BB/BE/SN/MV); DHHN2016 heights"


class DeStateSource:
    kind = "buildings3d"
    licence_info = LicenceInfo("", "", "", "")
    portal = ""
    product = ""

    def __init__(self, params: dict) -> None:
        self.params = params

    def plan(self, city_dir: Path) -> list[Item]:
        hint = (f"download {self.product} manually from {self.portal}; "
                f"put files in cities/<city>/cache/manual/{self.id}/; "
                "verify the exact attribution wording on the product page")
        return [Item(name=self.id, bbox=None, manual=True, hint=hint)]

    def fetch(self, items: list[Item], cache) -> list[Path]:
        folder = f"cities/<city>/cache/manual/{self.id}/"
        raise ManualDownloadNeeded([f"{self.product} package"], folder)

    def licence(self) -> LicenceInfo:
        # city.yaml sources.<id>.attribution overrides the placeholder
        # (R4: exact wording is verified from the product page at download
        # time and recorded in city.yaml).
        if self.params.get("attribution"):
            return LicenceInfo(
                self.licence_info.id, self.licence_info.url,
                self.params["attribution"], self.licence_info.modified_note)
        return self.licence_info


class Lod2DeBy(DeStateSource):
    id = "lod2_de_by"
    licence_info = LicenceInfo(
        "CC-BY-4.0", "https://geodaten.bayern.de/opengeodata/",
        "Geobasisdaten: Bayerische Vermessungsverwaltung – "
        "www.geodaten.bayern.de, Lizenz: CC BY 4.0",
        DE_COORD)
    portal = "https://geodaten.bayern.de/opengeodata"
    product = "LoD2 2 km tiles"


class Lod2DeNw(DeStateSource):
    id = "lod2_de_nw"
    licence_info = LicenceInfo(
        "dl-de/zero-2-0", "https://opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/",
        "© Geobasisdaten NRW (product page wording to be verified)",
        DE_COORD + "; 1 km tiles in directory listings")
    portal = "https://opengeodata.nrw.de/produkte/geobasis/3dg/lod2_gml/"
    product = "LoD2 1 km tiles"


class Lod2DeHe(DeStateSource):
    id = "lod2_de_he"
    licence_info = LicenceInfo(
        "dl-de/by-2-0", "https://gds.hessen.de/",
        "© Hessische Vermessung (product page wording to be verified)",
        DE_COORD + "; county packages via the Downloadcenter")
    portal = "https://gds.hessen.de/"
    product = "LoD2 county package"


class Dgm1DeBy(Lod2DeBy):
    id = "dgm1_de_by"
    kind = "dem"
    licence_info = LicenceInfo(
        "CC-BY-4.0", "https://geodaten.bayern.de/opengeodata/",
        "Geobasisdaten: Bayerische Vermessungsverwaltung – "
        "www.geodaten.bayern.de, Lizenz: CC BY 4.0",
        DE_COORD + "; 1 m DGM1 GeoTIFF")
    product = "DGM1 1 km GeoTIFF"


class Dgm1DeNw(Lod2DeNw):
    id = "dgm1_de_nw"
    kind = "dem"
    licence_info = LicenceInfo(
        "dl-de/zero-2-0", "https://opengeodata.nrw.de/produkte/geobasis/dgm1/",
        "© Geobasisdaten NRW (product page wording to be verified)",
        DE_COORD + "; DGM1 ASCII tiles")
    portal = "https://opengeodata.nrw.de/produkte/geobasis/dgm1/"
    product = "DGM1 tiles"


class Dgm1DeHe(Dgm1DeBy):
    id = "dgm1_de_he"
    kind = "dem"
    licence_info = Lod2DeHe.licence_info
    portal = "https://gds.hessen.de/"
    product = "DGM1 county package"
