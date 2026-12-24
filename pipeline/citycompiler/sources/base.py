"""Shared adapter protocol types (A1.3)."""

from __future__ import annotations

from dataclasses import dataclass

@dataclass
class LicenceInfo:
    id: str
    url: str
    attribution: str
    modified_note: str


@dataclass
class Item:
    """One planned download (bbox in WGS84 lat/lon; manual items carry a hint)."""

    name: str
    bbox: tuple[float, float, float, float] | None  # (south, west, north, east)
    url: str = ""
    manual: bool = False
    hint: str = ""


class SourceError(Exception):
    pass


class ManualDownloadNeeded(SourceError):
    def __init__(self, files: list[str], folder: str) -> None:
        super().__init__(f"manual download needed: {files} -> {folder}")
        self.files = files
        self.folder = folder


OSM_LICENCE = LicenceInfo(
    id="ODbL-1.0",
    url="https://opendatacommons.org/licenses/odbl/1-0/",
    attribution="© OpenStreetMap contributors",
    modified_note="extracted and converted to the game frame",
)
