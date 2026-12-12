"""The TS contract (packages/types) and the Python mirror must never drift."""
import re
from pathlib import Path

from app.schema import TRACE_EVENT_KINDS, TRACE_STEP_KEYS, StructureType, ViewType

TS = (Path(__file__).resolve().parents[2] / "packages" / "types" / "src" / "index.ts").read_text(encoding="utf-8")


def ts_enum(name: str) -> dict[str, str]:
    body = re.search(r"export enum %s \{(.*?)\n\}" % name, TS, re.S).group(1)
    return dict(re.findall(r"(\w+)\s*=\s*\"([^\"]+)\"", body))


def test_structure_type_matches_ts():
    assert ts_enum("StructureType") == {m.name: m.value for m in StructureType}


def test_view_type_matches_ts():
    assert ts_enum("ViewType") == {m.name: m.value for m in ViewType}


def ts_list(name: str) -> set[str]:
    body = re.search(r"export const %s: readonly StructureType\[\] = \[(.*?)\]" % name, TS, re.S).group(1)
    return {StructureType[m].value for m in re.findall(r"StructureType\.(\w+)", body)}


def test_supported_types_match_ts():
    from app.schema import SUPPORTED_STRUCTURE_TYPES, V1_STRUCTURE_TYPES, V2_STRUCTURE_TYPES

    assert ts_list("V1_STRUCTURE_TYPES") == {t.value for t in V1_STRUCTURE_TYPES}
    assert ts_list("V2_STRUCTURE_TYPES") == {t.value for t in V2_STRUCTURE_TYPES}
    assert {t.value for t in SUPPORTED_STRUCTURE_TYPES} == ts_list("V1_STRUCTURE_TYPES") | ts_list("V2_STRUCTURE_TYPES")
    assert StructureType.SEGMENT_TREE not in SUPPORTED_STRUCTURE_TYPES  # v3 stays off


def test_event_kinds_match_ts():
    union = re.search(r"export type TraceEvent =(.*?);\n", TS, re.S).group(1)
    kinds = set(re.findall(r"\"(\w+)\"", re.sub(r"name: string|frame: CallFrame", "", union)))
    kinds = {k for k in kinds if k in TRACE_EVENT_KINDS or "_" in k}
    assert kinds == TRACE_EVENT_KINDS


def test_trace_step_keys_match_ts():
    body = re.search(r"export interface TraceStep \{(.*?)\n\}", TS, re.S).group(1)
    keys = set(re.findall(r"^\s{2}(\w+)\??:", body, re.M))
    assert keys == TRACE_STEP_KEYS
