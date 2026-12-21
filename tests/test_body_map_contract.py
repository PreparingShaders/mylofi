"""Contract tests for the muscle registry, geometry JSON and generated SVGs."""

from __future__ import annotations

import json
from pathlib import Path
from xml.etree import ElementTree as ET

from app.services.muscle_map import (
    BODY_MUSCLE_GROUPS,
    GROUP_ICON_VIEW,
    GROUP_ONLY_SVG_REGIONS,
    MUSCLE_GROUPS,
    MUSCLE_REGIONS,
    REGION_ICON_VIEW,
    SVG_REGION_BINDINGS,
    canonical_regions_for_group,
    muscle_icons_payload,
    region_group,
    registry_payload,
)

ROOT = Path(__file__).resolve().parent.parent
GEOMETRY_PATH = ROOT / "scripts" / "body_map_geometry.json"
SVG_PATHS = {
    "front": ROOT / "static" / "images" / "body-map" / "body-front.svg",
    "back": ROOT / "static" / "images" / "body-map" / "body-back.svg",
}
MUSCLES_DIR = ROOT / "static" / "images" / "body-map" / "muscles"
SVG_NS = "{http://www.w3.org/2000/svg}"


def _read_svg(view: str) -> ET.Element:
    return ET.fromstring(SVG_PATHS[view].read_text(encoding="utf-8"))


def _svg_path_regions(view: str) -> list[str]:
    root = _read_svg(view)
    return [
        path.attrib["data-region"]
        for path in root.iter(f"{SVG_NS}path")
        if "data-region" in path.attrib
    ]


def _svg_groups(view: str) -> list[ET.Element]:
    root = _read_svg(view)
    return [
        elem
        for elem in root.iter(f"{SVG_NS}g")
        if "data-muscle" in elem.attrib
    ]


def test_eleven_body_groups_match_svg_groups():
    assert len(BODY_MUSCLE_GROUPS) == 11
    assert set(BODY_MUSCLE_GROUPS) <= set(MUSCLE_GROUPS)
    svg_groups = set()
    for view in SVG_PATHS:
        svg_groups |= {g.attrib["data-muscle"] for g in _svg_groups(view)}
    assert svg_groups == set(BODY_MUSCLE_GROUPS)

    for view in SVG_PATHS:
        root = _read_svg(view)
        assert root.attrib.get("role") == "group"
        for group in _svg_groups(view):
            slug = group.attrib["data-muscle"]
            assert group.attrib.get("data-label")
            assert group.attrib.get("aria-label")
            assert group.attrib.get("data-level") == "0"
            assert group.find(f"{SVG_NS}title") is not None
            for path in group.findall(f"{SVG_NS}path"):
                region = path.attrib["data-region"]
                assert region in SVG_REGION_BINDINGS
                assert SVG_REGION_BINDINGS[region]["group"] == slug


def test_every_geometry_region_is_bound_or_explicitly_group_only():
    geometry = json.loads(GEOMETRY_PATH.read_text(encoding="utf-8"))
    geometry_regions: set[str] = set()
    for view in ("front", "back"):
        for group_slug, regions in geometry[view]["groups"].items():
            for geometry_region, _polys in regions:
                geometry_regions.add(geometry_region)
                binding = SVG_REGION_BINDINGS.get(geometry_region)
                assert binding is not None, geometry_region
                assert binding["group"] == group_slug
        for geometry_region, _polys in geometry[view].get("soft", []):
            geometry_regions.add(geometry_region)
            assert geometry_region in SVG_REGION_BINDINGS

    for view in SVG_PATHS:
        for region in _svg_path_regions(view):
            assert region in geometry_regions
            assert region in SVG_REGION_BINDINGS

    for slug in SVG_REGION_BINDINGS:
        assert slug in geometry_regions, f"binding has no geometry: {slug}"

    # Every binding is either canonical or explicitly marked group_only.
    for slug, binding in SVG_REGION_BINDINGS.items():
        if binding["region"] is None:
            assert bindings_group_only(slug)
        else:
            assert binding["region"] in MUSCLE_REGIONS
            assert binding["group"] == region_group(binding["region"])
            assert slug in MUSCLE_REGIONS[binding["region"]]["svg_regions"]


def bindings_group_only(slug: str) -> bool:
    return bool(SVG_REGION_BINDINGS[slug].get("group_only")) and slug in GROUP_ONLY_SVG_REGIONS


def test_abdominal_segments_belong_to_one_canonical_region():
    assert MUSCLE_REGIONS["rectus_abdominis"]["group"] == "abs"
    assert set(MUSCLE_REGIONS["rectus_abdominis"]["svg_regions"]) == {
        "abs_segment_1",
        "abs_segment_2",
        "abs_segment_3",
        "abs_segment_4",
    }
    for segment in MUSCLE_REGIONS["rectus_abdominis"]["svg_regions"]:
        assert SVG_REGION_BINDINGS[segment]["region"] == "rectus_abdominis"
    deltoids = set(canonical_regions_for_group("shoulders"))
    assert {"deltoid_anterior", "deltoid_lateral", "deltoid_posterior"} <= deltoids


def test_soleus_spans_both_views_and_side_is_visual_only():
    geometry = json.loads(GEOMETRY_PATH.read_text(encoding="utf-8"))
    for view in ("front", "back"):
        regions = {
            region
            for _, pairs in geometry[view]["groups"].items()
            for region, _ in pairs
        }
        assert "soleus" in regions
        assert SVG_REGION_BINDINGS["soleus"]["region"] == "soleus"

    for view in SVG_PATHS:
        root = _read_svg(view)
        sides = {
            path.attrib.get("data-side")
            for path in root.iter(f"{SVG_NS}path")
            if path.attrib.get("data-region") == "soleus"
        }
        assert sides == {"left", "right"}


def test_every_canonical_region_is_drawn_in_the_generated_svgs():
    drawn = set()
    for view in SVG_PATHS:
        drawn.update(_svg_path_regions(view))

    for region, entry in MUSCLE_REGIONS.items():
        for slug in entry["svg_regions"]:
            assert slug in drawn, f"{region}: {slug} отсутствует в SVG"
        binding = entry["svg_regions"][0]
        assert SVG_REGION_BINDINGS[binding]["region"] == region

    # Regions that used to have no primary exercise are physically drawn too.
    for slug in (
        "teres_major",
        "serratus_1",
        "serratus_2",
        "serratus_3",
        "forearm_brachioradialis",
        "forearm_brachioradialis_back",
        "fibularis",
    ):
        assert slug in drawn


def test_unknown_slugs_are_rejected():
    for slug, entry in MUSCLE_REGIONS.items():
        assert entry["group"] in BODY_MUSCLE_GROUPS
        assert region_group(slug) == entry["group"]

    # Every canonical SVG slug is mapped by exactly one canonical region.
    seen: set[str] = set()
    for region, entry in MUSCLE_REGIONS.items():
        for slug in entry["svg_regions"]:
            assert slug not in seen
            seen.add(slug)
            binding = SVG_REGION_BINDINGS[slug]
            assert binding["region"] == region
            assert binding["group_only"] is False

    # The generated files expose the interactive role semantics and CSS hooks.
    front = SVG_PATHS["front"].read_text(encoding="utf-8")
    assert 'role="group"' in front
    assert 'path[data-level="4"]' in front
    assert 'path[data-state="high_fatigue"]' in front
    assert "vector-effect: non-scaling-stroke" in front


def _assert_muscle_zone_svg(
    path: Path,
    *,
    kind: str,
    slug: str,
    view: str,
    allowed_regions: set[str],
) -> None:
    assert path.exists(), f"missing muscle zone: {path}"
    text = path.read_text(encoding="utf-8")
    assert "<script" not in text
    assert "<image" not in text
    root = ET.fromstring(text)
    assert root.tag == f"{SVG_NS}svg"
    assert f"muscle-zone--{kind}" in root.attrib.get("class", "")
    assert "body-map" in root.attrib.get("class", "").split()
    assert root.attrib.get("data-kind") == kind
    assert root.attrib.get("data-view") == view
    view_box = [float(part) for part in root.attrib.get("viewBox", "").split()]
    assert len(view_box) == 4, f"bad viewBox for {slug}"
    view_x, view_y, view_w, view_h = view_box
    assert 0 <= view_x < 600 and 0 <= view_y < 1000
    assert view_w > 0 and view_h > 0
    assert view_x + view_w <= 600 + 1e-6
    assert view_y + view_h <= 1000 + 1e-6
    scope_attr = "data-muscle" if kind == "group" else "data-region"
    assert root.attrib.get(scope_attr) == slug
    assert root.find(f"{SVG_NS}title") is not None

    # A body silhouette provides the context for the highlighted zone.
    base_layer = next(
        (elem for elem in root.iter(f"{SVG_NS}g")
         if elem.attrib.get("class") == "body-map__base-layer"),
        None,
    )
    assert base_layer is not None, f"missing body base: {slug}"
    assert base_layer.find(f"{SVG_NS}path[@class='body-map__base']") is not None

    # The preview reuses the real body-map muscle layer (all visible groups),
    # not a stripped-down target-only silhouette.
    muscles_layer = next(
        (elem for elem in root.iter(f"{SVG_NS}g")
         if elem.attrib.get("class") == "body-map__muscles"),
        None,
    )
    assert muscles_layer is not None, f"missing body muscles layer: {slug}"
    assert muscles_layer.findall(f"{SVG_NS}g"), f"empty muscles layer: {slug}"

    target = next(
        (elem for elem in root.iter(f"{SVG_NS}g")
         if elem.attrib.get("class") == "muscle-zone__target"),
        None,
    )
    assert target is not None, f"missing target layer: {slug}"
    assert target.attrib.get(scope_attr) == slug
    paths = list(target.findall(f"{SVG_NS}path"))
    assert paths, f"zone has no paths: {slug}"
    sides = set()
    for path_el in paths:
        region = path_el.attrib["data-region"]
        assert region in allowed_regions, f"{slug}: unexpected region {region}"
        side = path_el.attrib.get("data-side")
        assert side in {"left", "right"}
        sides.add(side)
    assert sides == {"left", "right"}


def test_every_body_group_has_a_zone_preview():
    groups_dir = MUSCLES_DIR / "groups"
    assert groups_dir.is_dir()
    generated = {p.name for p in groups_dir.glob("*.svg")}
    assert generated == {f"{slug}.svg" for slug in BODY_MUSCLE_GROUPS}
    assert set(GROUP_ICON_VIEW) == set(BODY_MUSCLE_GROUPS)

    geometry = json.loads(GEOMETRY_PATH.read_text(encoding="utf-8"))
    for slug in BODY_MUSCLE_GROUPS:
        view = GROUP_ICON_VIEW[slug]
        allowed = {
            region
            for region, _polys in geometry[view]["groups"][slug]
        }
        _assert_muscle_zone_svg(
            groups_dir / f"{slug}.svg",
            kind="group",
            slug=slug,
            view=view,
            allowed_regions=allowed,
        )


def test_every_canonical_muscle_has_a_zone_preview():
    regions_dir = MUSCLES_DIR / "regions"
    assert regions_dir.is_dir()
    generated = {p.name for p in regions_dir.glob("*.svg")}
    assert generated == {f"{region}.svg" for region in MUSCLE_REGIONS}
    assert set(REGION_ICON_VIEW) == set(MUSCLE_REGIONS)

    for region, entry in MUSCLE_REGIONS.items():
        view = REGION_ICON_VIEW[region]
        allowed = set(entry["svg_regions"])
        _assert_muscle_zone_svg(
            regions_dir / f"{region}.svg",
            kind="region",
            slug=region,
            view=view,
            allowed_regions=allowed,
        )


def test_muscle_icons_payload_matches_generated_files():
    payload = muscle_icons_payload()
    registry = registry_payload()
    assert registry["muscle_icons"] == payload

    assert set(payload["groups"]) == set(BODY_MUSCLE_GROUPS)
    assert set(payload["regions"]) == set(MUSCLE_REGIONS)
    assert "full_body" not in payload["groups"]
    assert "cardio" not in payload["groups"]

    for slug, icon in payload["groups"].items():
        assert icon["label"] == MUSCLE_GROUPS[slug]
        assert icon["group"] == slug and icon["region"] is None
        assert icon["kind"] == "group"
        assert icon["view"] == GROUP_ICON_VIEW[slug]
        assert icon["src"] == f"/static/images/body-map/muscles/groups/{slug}.svg"
        assert (ROOT / icon["src"].lstrip("/")).is_file()

    for region, icon in payload["regions"].items():
        assert icon["label"] == MUSCLE_REGIONS[region]["label"]
        assert icon["group"] == MUSCLE_REGIONS[region]["group"]
        assert icon["region"] == region
        assert icon["kind"] == "region"
        assert icon["view"] == REGION_ICON_VIEW[region]
        assert icon["src"] == f"/static/images/body-map/muscles/regions/{region}.svg"
        assert (ROOT / icon["src"].lstrip("/")).is_file()


def test_chest_is_split_into_three_heads_in_registry_and_geometry():
    chest_regions = {
        key for key, entry in MUSCLE_REGIONS.items()
        if entry["group"] == "chest"
    }
    assert chest_regions == {
        "chest_clavicular",
        "chest_sternocostal",
        "chest_abdominal",
    }
    for geometry_file in (GEOMETRY_PATH, ROOT / "scripts" / "body_map_geometry_female.json"):
        geometry = json.loads(geometry_file.read_text(encoding="utf-8"))
        chest_geometry = {
            region
            for slug, regions in geometry["front"]["groups"].items()
            if slug == "chest"
            for region, _polys in regions
        }
        assert chest_geometry == chest_regions
    for view in SVG_PATHS:
        root = _read_svg(view)
        for path in root.iter(f"{SVG_NS}path"):
            assert path.attrib.get("data-region") != "chest_pectoral"
    for suffix in ("", "-female"):
        front = ET.fromstring(
            (SVG_PATHS["front"].parent / f"body-front{suffix}.svg").read_text(encoding="utf-8")
        )
        chest_regions_in_svg = {
            path.attrib["data-region"]
            for path in front.iter(f"{SVG_NS}path")
            if path.attrib.get("data-region", "").startswith("chest_")
        }
        assert chest_regions_in_svg == chest_regions


def test_female_muscle_zone_previews_match_payload():
    payload = muscle_icons_payload("female")
    assert set(payload["groups"]) == set(BODY_MUSCLE_GROUPS)
    assert set(payload["regions"]) == set(MUSCLE_REGIONS)
    for icon in list(payload["groups"].values()) + list(payload["regions"].values()):
        assert "/muscles/female/" in icon["src"]
        assert (ROOT / icon["src"].lstrip("/")).is_file()
    # Font/background are the same body map; the chest already has three heads.
    chest = payload["regions"]["chest_sternocostal"]
    svg_text = (ROOT / chest["src"].lstrip("/")).read_text(encoding="utf-8")
    assert 'data-region="chest_sternocostal"' in svg_text
    assert 'data-region="chest_clavicular"' in svg_text
    assert 'data-region="chest_abdominal"' in svg_text
