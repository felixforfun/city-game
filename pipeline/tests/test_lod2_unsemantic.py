"""LoD2 CityGML: bare-polygon (unsemantic) classification must work.

Real example: Bavarian ADV LoD2 (lod2_de_by) references bare gml:Polygon
elements from bldg:lod2Solid — no Ground/Wall/RoofSurface wrappers. The
geometric fallback must classify vertical -> wall, planar at min-z -> ground,
planar above min-z -> roof (first seen live on a real slice build, R-13).
"""

from __future__ import annotations

from pathlib import Path

from citycompiler.sources.lod2_citygml import read_lod2

GML = """<?xml version="1.0" encoding="UTF-8"?>
<core:CityModel xmlns:core="http://www.opengis.net/citygml/2.0"
    xmlns:bldg="http://www.opengis.net/citygml/building/2.0"
    xmlns:gml="http://www.opengis.net/gml">
  <core:cityObjectMember>
    <bldg:Building gml:id="B1">
      <bldg:measuredHeight uom="m">9.0</bldg:measuredHeight>
      <bldg:lod2Solid>
        <gml:Solid><gml:exterior><gml:CompositeSurface srsName="EPSG:25832">
          <gml:surfaceMember>
            <gml:Polygon gml:id="P1">
              <gml:exterior><gml:LinearRing>
                <gml:posList srsDimension="3">
                  0 0 100.0 10 0 100.0 10 10 100.0 0 10 100.0 0 0 100.0
                </gml:posList>
              </gml:LinearRing></gml:exterior>
            </gml:Polygon>
          </gml:surfaceMember>
          <gml:surfaceMember>
            <gml:Polygon gml:id="P2">
              <gml:exterior><gml:LinearRing>
                <gml:posList srsDimension="3">
                  0 0 100.0 0 10 100.0 0 10 109.0 0 0 109.0 0 0 100.0
                </gml:posList>
              </gml:LinearRing></gml:exterior>
            </gml:Polygon>
          </gml:surfaceMember>
          <gml:surfaceMember>
            <gml:Polygon gml:id="P3">
              <gml:exterior><gml:LinearRing>
                <gml:posList srsDimension="3">
                  0 0 109.0 10 0 109.0 10 10 109.0 0 10 109.0 0 0 109.0
                </gml:posList>
              </gml:LinearRing></gml:exterior>
            </gml:Polygon>
          </gml:surfaceMember>
        </gml:CompositeSurface></gml:exterior></gml:Solid>
      </bldg:lod2Solid>
    </bldg:Building>
  </core:cityObjectMember>
</core:CityModel>
"""


def test_bare_polygons_classified_geometrically(tmp_path: Path) -> None:
    gml = tmp_path / "bare.gml"
    gml.write_text(GML, encoding="utf-8")
    recs = read_lod2(gml)
    assert len(recs) == 1
    kinds = [p.kind for p in recs[0].polygons]
    assert kinds == ["GroundSurface", "WallSurface", "RoofSurface"]


def test_semantic_surfaces_are_untouched(tmp_path: Path) -> None:
    """Negative control: a semantically wrapped surface keeps its kind."""
    # P3's plane sits at z=109, so bare geometry would classify it "roof";
    # wrapping it as bldg:GroundSurface must win over the geometry.
    wrapped = GML.replace(
        "<gml:Polygon gml:id=\"P3\">",
        "<bldg:GroundSurface gml:id=\"R\"><gml:lod2MultiSurface>"
        "<gml:MultiSurface><gml:surfaceMember>"
        "<gml:Polygon gml:id=\"P3\">")
    wrapped = wrapped.replace(
        "</gml:Polygon>\n          </gml:surfaceMember>"
        "\n        </gml:CompositeSurface>",
        "</gml:Polygon></gml:surfaceMember></gml:MultiSurface>"
        "</gml:lod2MultiSurface></bldg:GroundSurface>"
        "</gml:surfaceMember>\n        </gml:CompositeSurface>")
    gml = tmp_path / "wrapped.gml"
    gml.write_text(wrapped, encoding="utf-8")
    recs = read_lod2(gml)
    kinds = [p.kind for p in recs[0].polygons]
    assert kinds[0] == "GroundSurface"
    assert kinds[-1] == "GroundSurface"  # from the wrapper, geometry says roof

